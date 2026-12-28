import {
  output,
  TxBuilder,
  type MeshWallet,
  type NetworkInput,
  type UTxO,
} from "@meshsdk/core";

import { LendingContract, MAX_PRICE_AGE_MS, decodeLoanPrice, encodeLoanPrice, settingsRefFor } from "./lending.js";
import { fetchKrakenAdaUsd } from "./loan-price.js";
import { waitForTx, type ChainProvider } from "./node.js";

/** What the browser sends: its own address and UTxOs plus the offer it wants to open. */
export type OpenCosignRequest = {
  offerRef: string;
  collateral: string;
  borrowerAddress: string;
  utxos: UTxO[];
};

export type OpenCosignConfig = {
  provider: ChainProvider;
  network: NetworkInput;
  publisher: MeshWallet;
  stableUnit: string;
  publisherAddress: string;
  treasury: string;
  settingsRef: ReturnType<typeof settingsRefFor>;
  artifactOraclePublicKey?: string;
};

export function parseOpenCosignRequest(body: unknown): OpenCosignRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { offerRef, collateral, borrowerAddress, utxos } = body as Record<string, unknown>;
  if (typeof offerRef !== "string" || !/^[0-9a-f]{64}#\d+$/i.test(offerRef)) return null;
  if (typeof collateral !== "string" || !/^[1-9]\d*$/.test(collateral)) return null;
  if (typeof borrowerAddress !== "string" || !/^addr_test1[0-9a-z]+$/.test(borrowerAddress)) return null;
  if (!Array.isArray(utxos) || utxos.length === 0 || utxos.length > 20) return null;
  return { offerRef, collateral, borrowerAddress, utxos: utxos as UTxO[] };
}

async function utxoAt(provider: ChainProvider, ref: string): Promise<UTxO> {
  const match = /^([0-9a-f]{64})#(\d+)$/i.exec(ref);
  if (!match) throw new Error("La referencia debe ser <txHash>#<outputIndex>.");
  const txHash = match[1]!;
  const index = Number(match[2]);
  const utxo = (await provider.fetchUTxOs(txHash, index)).find(
    (u) => u.input.txHash === txHash && u.input.outputIndex === index,
  );
  if (!utxo) throw new Error(`No se encontró el UTxO ${ref}.`);
  return utxo;
}

/** True when the price UTxO still has the 120 s validity window `priceBounds` requires. */
export function isReusablePrice(utxo: UTxO, now = Date.now()): boolean {
  if (!utxo.output.plutusData) return false;
  try {
    return now - decodeLoanPrice(utxo.output.plutusData).observedAt < MAX_PRICE_AGE_MS - 120_000;
  } catch {
    return false;
  }
}

/** Reuses an unspent price UTxO that still has a full validity window, so we do not leave 2 ADA behind per attempt. */
async function freshPrice(config: OpenCosignConfig, address: string): Promise<UTxO | undefined> {
  const utxos = await config.provider.fetchAddressUTxOs(address);
  return utxos.find((u) => isReusablePrice(u));
}

/** Publishes a fresh ADA/USD price with the publisher wallet and returns that UTxO. */
async function publishPrice(config: OpenCosignConfig): Promise<UTxO> {
  const address = await config.publisher.getChangeAddress();
  const existing = await freshPrice(config, address);
  if (existing) return existing;
  const price = await fetchKrakenAdaUsd();
  const built = await new TxBuilder({ network: config.network, provider: config.provider }).build(
    [
      output({
        address,
        value: { lovelace: 2_000_000n },
        datum: {
          type: "inline",
          data: encodeLoanPrice({ stableUnitsPerAda: BigInt(price.stableUnitsPerAda), observedAt: price.observedAt }),
        },
        label: "price",
      }),
    ],
    { payer: config.publisher },
  );
  await built.sign();
  await built.submit();
  await waitForTx(config.provider, built.txHash, address);
  const utxo = (await config.provider.fetchUTxOs(built.txHash)).find((u) => u.output.plutusData);
  if (!utxo) throw new Error("La transacción de precio no dejó ningún UTxO con datum.");
  return utxo;
}

/**
 * Builds the borrower's `openOffer` transaction on the server (payer = the
 * borrower's own snapshot, read from chain) and adds only the publisher's
 * witness. The offer and the price come from chain, never from the request
 * body, so the publisher key can only ever sign a valid opening.
 */
export async function cosignOpen(
  config: OpenCosignConfig,
  request: OpenCosignRequest,
): Promise<{ tx: string; txHash: string; priceRef: string }> {
  const offerUtxo = await utxoAt(config.provider, request.offerRef);
  const priceUtxo = await publishPrice(config);
  const borrowerWallet = {
    getChangeAddress: async () => request.borrowerAddress,
    getUtxos: async () => request.utxos,
  };
  const contract = new LendingContract({
    provider: config.provider,
    network: config.network,
    wallet: borrowerWallet as never,
    stablePolicy: config.stableUnit.slice(0, 56),
    stableTokenName: config.stableUnit.slice(56),
    oraclePublisher: config.publisherAddress,
    protocolTreasury: config.treasury,
    settings: config.settingsRef,
    artifactOraclePublicKey: config.artifactOraclePublicKey,
  });
  const built = await contract.openOffer(offerUtxo, { collateral: BigInt(request.collateral), priceUtxo });
  await built.sign({ signers: [config.publisher], partial: true });
  return {
    tx: built.partialTx,
    txHash: built.txHash,
    priceRef: `${priceUtxo.input.txHash}#${priceUtxo.input.outputIndex}`,
  };
}

import {
  MeshWallet,
  networkConfig,
  output,
  TxBuilder,
  unixTimeToEnclosingSlot,
  type BuiltTx,
  type NetworkInput,
  type UTxO,
} from "@meshsdk/core";

import { deriveArtifactAttributes } from "./artifact-attributes.js";
import { oraclePublicKey } from "./artifact-oracle-service.js";
import { deriveArtifactSeed } from "./artifact-randomness.js";
import { chainTime } from "./chain.js";
import {
  decodeArtifactRequest,
  deriveRewardTokenName,
  encodeLoanPrice,
  LendingContract,
  settingsRefFor,
  type SignedArtifactOracleReport,
} from "./lending.js";
import { fetchKrakenAdaUsd } from "./loan-price.js";
import { launchSettings } from "./settings.js";
import {
  createProvider,
  loadEnv,
  resolveNetwork,
  waitForTx,
  type ChainEnv,
  type ChainProvider,
} from "./node.js";

// Drives the lending contract and the artifact request cycle from the terminal.
// Every builder lives in ./lending.ts; this file only wires environment, signing
// and transaction submission so the whole path can be run on Preprod:
//
//   npm run start:artifact -- settings-init [delayMs]
//   npm run start:artifact -- price
//   npm run start:artifact -- offer <principal> <repayment> <days>
//   npm run start:artifact -- open <offerRef> <collateral> <priceRef>
//   npm run start:artifact -- repay <loanRef> <amount>
//   npm run start:artifact -- request <loanId> <borrower|lender> <minutesAhead>
//   npm run start:artifact -- finalize <loanId> <borrower|lender>
//   npm run start:artifact -- cancel <loanId> <borrower|lender>

const REQUIRED = [
  "LENDING_STABLE_UNIT",
  "LENDING_PUBLISHER_ADDRESS",
  "PLATFORM_TREASURY",
  "SETTINGS_SEED_TX_HASH",
  "SETTINGS_SEED_OUTPUT_INDEX",
  "SETTINGS_AUTH_KEY_HASH",
  "SETTINGS_APPLY_DELAY_MS",
] as const;

function requireEnv(): ChainEnv {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing required configuration: ${loaded.missing.join(", ")}. See .env.example.`);
  const missing = REQUIRED.filter((key) => !(process.env[key] ?? "").trim());
  if (missing.length > 0) throw new Error(`Missing required configuration: ${missing.join(", ")}. See .env.example.`);
  return loaded.env;
}

async function walletFrom(words: string[], provider: ChainProvider, networkId: 0 | 1): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

const publisherWords = () => (process.env.PUBLISHER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

/** Connects the wallet in MNEMONIC (the borrower/lender) plus the contract config. */
async function connect() {
  const env = requireEnv();
  const provider = createProvider(env.provider);
  const network: NetworkInput = await resolveNetwork(env, provider);
  const networkId = networkConfig(network).networkId;
  const wallet = await walletFrom(env.mnemonic, provider, networkId);
  const stableUnit = process.env.LENDING_STABLE_UNIT!.trim().toLowerCase();
  const seed = (process.env.ARTIFACT_ORACLE_SEED ?? "").trim();
  const contract = new LendingContract({
    provider,
    network,
    wallet,
    stablePolicy: stableUnit.slice(0, 56),
    stableTokenName: stableUnit.slice(56),
    oraclePublisher: process.env.LENDING_PUBLISHER_ADDRESS!.trim(),
    protocolTreasury: process.env.PLATFORM_TREASURY!.trim(),
    settings: settingsRefFor(
      {
        seedUtxo: {
          txHash: process.env.SETTINGS_SEED_TX_HASH!.trim(),
          outputIndex: Number(process.env.SETTINGS_SEED_OUTPUT_INDEX),
        },
        authKeyHash: process.env.SETTINGS_AUTH_KEY_HASH!.trim(),
        applyDelay: Number(process.env.SETTINGS_APPLY_DELAY_MS),
      },
      networkId,
    ),
    artifactOraclePublicKey: /^[0-9a-f]{64}$/i.test(seed) ? oraclePublicKey(seed) : undefined,
  });
  return { provider, network, networkId, wallet, contract };
}

type Ctx = Awaited<ReturnType<typeof connect>>;

async function submit(built: BuiltTx, provider: ChainProvider, address: string): Promise<string> {
  await built.sign();
  await built.submit();
  await waitForTx(provider, built.txHash, address);
  return built.txHash;
}

/** Parses `<txHash>#<outputIndex>` and fetches that UTxO. */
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

async function findRequest({ provider, contract, networkId }: Ctx, requestId: string): Promise<UTxO> {
  const utxos = await provider.fetchAddressUTxOs(contract.artifactRequestAddress);
  const found = utxos.find((utxo) => {
    if (!utxo.output.plutusData) return false;
    try {
      return decodeArtifactRequest(utxo.output.plutusData, networkId).requestId === requestId;
    } catch {
      return false;
    }
  });
  if (!found) throw new Error(`No hay una solicitud ${requestId} en ${contract.artifactRequestAddress}.`);
  return found;
}

const role = (value: string | undefined): "borrower" | "lender" => {
  if (value !== "borrower" && value !== "lender") throw new Error("El rol debe ser borrower o lender.");
  return value;
};

const amount = (value: string | undefined, field: string): bigint => {
  if (!/^\d+$/.test(value ?? "") || BigInt(value!) <= 0n) throw new Error(`${field} debe ser un entero positivo.`);
  return BigInt(value!);
};

async function publishPrice(): Promise<void> {
  const words = publisherWords();
  if (words.length === 0) throw new Error("PUBLISHER_MNEMONIC is required to publish the price.");
  const env = requireEnv();
  const provider = createProvider(env.provider);
  const network: NetworkInput = await resolveNetwork(env, provider);
  const wallet = await walletFrom(words, provider, networkConfig(network).networkId);
  const address = await wallet.getChangeAddress();
  const price = await fetchKrakenAdaUsd();
  const built = await new TxBuilder({ network, provider }).build(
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
    { payer: wallet },
  );
  const txHash = await submit(built, provider, address);
  const priceUtxo = (await provider.fetchUTxOs(txHash)).find((utxo) => utxo.output.plutusData);
  if (!priceUtxo) throw new Error("La transacción no dejó ningún UTxO con datum de precio.");
  console.log(`Precio publicado: ${price.stableUnitsPerAda} por ADA (observedAt ${price.observedAt}).`);
  console.log(`  priceRef: ${priceUtxo.input.txHash}#${priceUtxo.input.outputIndex}`);
}

async function createOffer(principal: bigint, repayment: bigint, days: number): Promise<void> {
  const ctx = await connect();
  const address = await ctx.wallet.getChangeAddress();
  const dueAt = Date.now() + days * 86_400_000;
  const built = await ctx.contract.createOffer({ principal, repayment, dueAt });
  const txHash = await submit(built, ctx.provider, address);
  const offer = (await ctx.provider.fetchUTxOs(txHash)).find((utxo) => utxo.output.plutusData);
  if (!offer) throw new Error("La transacción no dejó ningún UTxO de oferta.");
  console.log(`Oferta publicada.  tx: ${txHash}`);
  console.log(`  offerRef: ${offer.input.txHash}#${offer.input.outputIndex}`);
}

async function openOffer(offerRef: string, collateral: bigint, priceRef: string): Promise<void> {
  const ctx = await connect();
  const words = publisherWords();
  if (words.length === 0) throw new Error("PUBLISHER_MNEMONIC is required: el publisher co-firma cada apertura.");
  const publisher = await walletFrom(words, ctx.provider, ctx.networkId);
  const built = await ctx.contract.openOffer(await utxoAt(ctx.provider, offerRef), {
    collateral,
    priceUtxo: await utxoAt(ctx.provider, priceRef),
  });
  // The lending validator requires the borrower and the oracle publisher to sign.
  await built.sign({ signers: [ctx.wallet, publisher] });
  const address = await ctx.wallet.getChangeAddress();
  await built.submit();
  const txHash = built.txHash;
  await waitForTx(ctx.provider, txHash, address);
  const loan = await ctx.contract.findLoan(txHash);
  console.log(`Préstamo abierto.  tx: ${txHash}`);
  if (loan) {
    console.log(`  loanRef: ${loan.utxo.input.txHash}#${loan.utxo.input.outputIndex}`);
    console.log(`  loanId: ${loan.datum.kind === "active" ? loan.datum.loanId : "?"}`);
  }
}

async function repayLoan(loanRef: string, value: bigint): Promise<void> {
  const ctx = await connect();
  const address = await ctx.wallet.getChangeAddress();
  const built = await ctx.contract.repay(await utxoAt(ctx.provider, loanRef), value);
  const txHash = await submit(built, ctx.provider, address);
  console.log(`Repago enviado.  tx: ${txHash}`);
}

async function createRequest(loanId: string, who: "borrower" | "lender", minutes: number): Promise<void> {
  const ctx = await connect();
  const requestId = deriveRewardTokenName(loanId, who);
  const unit = ctx.contract.rewardPolicyId + requestId;
  const ticket = (await ctx.wallet.getUtxos()).find((utxo) =>
    utxo.output.amount.some(({ unit: asset, quantity }) => asset === unit && BigInt(quantity) === 1n),
  );
  if (!ticket) throw new Error(`La wallet no tiene el ticket de ${who} del préstamo ${loanId}.`);
  const now = await chainTime(ctx.provider);
  const targetTime = now + minutes * 60_000;
  const targetSlot = BigInt(unixTimeToEnclosingSlot(targetTime, networkConfig(ctx.network).slotConfig));
  const built = await ctx.contract.createArtifactRequest(ticket, { loanId, role: who, targetSlot, targetTime });
  const txHash = await submit(built, ctx.provider, await ctx.wallet.getChangeAddress());
  console.log(`Solicitud creada.  tx: ${txHash}`);
  console.log(`  requestId: ${requestId}`);
  console.log(`  requestAddress: ${ctx.contract.artifactRequestAddress}`);
  console.log(`  slot objetivo: ${targetSlot} (~${new Date(targetTime).toISOString()})`);
}

async function fetchReport(ctx: Ctx, requestId: string): Promise<SignedArtifactOracleReport> {
  const base = process.env.ARTIFACT_ORACLE_URL ?? "http://127.0.0.1:8091";
  const url = new URL(`/report/${requestId}`, base);
  url.searchParams.set("address", ctx.contract.artifactRequestAddress);
  const response = await fetch(url);
  const body = (await response.json()) as {
    ready?: boolean;
    reason?: string;
    error?: string;
    report?: Record<string, string | number>;
  };
  if (!response.ok) throw new Error(`Oráculo: ${body.error ?? `HTTP ${response.status}`}`);
  if (!body.ready || !body.report) throw new Error(`El oráculo no tiene reporte: ${body.reason ?? "sin motivo"}`);
  const report = body.report;
  return {
    networkId: Number(report.networkId),
    requestId: String(report.requestId).toLowerCase(),
    targetSlot: BigInt(report.targetSlot!),
    blockSlot: BigInt(report.blockSlot!),
    blockHeight: BigInt(report.blockHeight!),
    blockHash: String(report.blockHash).toLowerCase(),
    signature: String(report.signature),
  };
}

async function finalizeRequest(loanId: string, who: "borrower" | "lender"): Promise<void> {
  const ctx = await connect();
  const requestId = deriveRewardTokenName(loanId, who);
  const report = await fetchReport(ctx, requestId);
  const built = await ctx.contract.finalizeArtifactRequest(await findRequest(ctx, requestId), report);
  const txHash = await submit(built, ctx.provider, await ctx.wallet.getChangeAddress());
  const seed = deriveArtifactSeed(requestId, report.blockHash);
  console.log(`Artefacto minteado.  tx: ${txHash}`);
  console.log(`  seed: ${seed}`);
  console.log(`  atributos: ${JSON.stringify(deriveArtifactAttributes(seed))}`);
  console.log("  metadata CIP-25 adjunta. El NFT ya minteado antes de este cambio no la tiene.");
}

async function cancelRequest(loanId: string, who: "borrower" | "lender"): Promise<void> {
  const ctx = await connect();
  const requestId = deriveRewardTokenName(loanId, who);
  const built = await ctx.contract.cancelArtifactRequest(await findRequest(ctx, requestId));
  const txHash = await submit(built, ctx.provider, await ctx.wallet.getChangeAddress());
  console.log(`Solicitud cancelada.  tx: ${txHash}`);
}

/** Launches the Settings instance and prints the four variables the other commands need. */
async function initSettings(applyDelay: number): Promise<void> {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Falta configuración: ${loaded.missing.join(", ")}.`);
  const env = loaded.env;
  const provider = createProvider(env.provider);
  const network: NetworkInput = await resolveNetwork(env, provider);
  // The publisher wallet owns the Settings and publishes prices, so it signs the deploy when set.
  const words = publisherWords().length > 0 ? publisherWords() : env.mnemonic;
  const wallet = await walletFrom(words, provider, networkConfig(network).networkId);
  const { built, deployment } = await launchSettings({ provider, wallet, network, applyDelay });
  const txHash = await submit(built, provider, await wallet.getChangeAddress());
  const publisherAddress = await wallet.getChangeAddress();
  const networkId = networkConfig(network).networkId;
  console.log(`Settings desplegado.  tx: ${txHash}`);
  console.log(`  SETTINGS_SEED_TX_HASH=${deployment.seedUtxo.txHash}`);
  console.log(`  SETTINGS_SEED_OUTPUT_INDEX=${deployment.seedUtxo.outputIndex}`);
  console.log(`  SETTINGS_AUTH_KEY_HASH=${deployment.authKeyHash}`);
  console.log(`  SETTINGS_APPLY_DELAY_MS=${deployment.applyDelay}`);
  console.log(`  LENDING_PUBLISHER_ADDRESS=${publisherAddress}`);
  const treasury = (process.env.PLATFORM_TREASURY ?? "").trim();
  const stableUnit = (process.env.LENDING_STABLE_UNIT ?? "").trim().toLowerCase();
  if (!treasury || !stableUnit) {
    console.log("  (faltan PLATFORM_TREASURY o LENDING_STABLE_UNIT: no puedo calcular LENDING_SCRIPT_ADDRESS)");
    return;
  }
  const contract = new LendingContract({
    provider,
    network,
    wallet,
    stablePolicy: stableUnit.slice(0, 56),
    stableTokenName: stableUnit.slice(56),
    oraclePublisher: publisherAddress,
    protocolTreasury: treasury,
    settings: settingsRefFor({ seedUtxo: deployment.seedUtxo, authKeyHash: deployment.authKeyHash, applyDelay: deployment.applyDelay }, networkId),
  });
  console.log(`  LENDING_SCRIPT_ADDRESS=${contract.address}`);
}

const USAGE =
  "Uso: settings-init | address | price | offer <principal> <repayment> <days> | open <offerRef> <collateral> <priceRef> | " +
  "repay <loanRef> <amount> | request <loanId> <borrower|lender> <minutesAhead> | " +
  "finalize <loanId> <borrower|lender> | cancel <loanId> <borrower|lender>";

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "address":
      console.log((await connect()).contract.address);
      break;
    case "settings-init":
      await initSettings(Number(args[0] ?? 0));
      break;
    case "price":
      await publishPrice();
      break;
    case "offer": {
      const days = Number(args[2]);
      if (!Number.isSafeInteger(days) || days <= 0) throw new Error(USAGE);
      await createOffer(amount(args[0], "principal"), amount(args[1], "repayment"), days);
      break;
    }
    case "open":
      await openOffer(args[0] ?? "", amount(args[1], "collateral"), args[2] ?? "");
      break;
    case "repay":
      await repayLoan(args[0] ?? "", amount(args[1], "amount"));
      break;
    case "request": {
      const minutes = Number(args[2]);
      if (!Number.isSafeInteger(minutes) || minutes < 10) throw new Error(`minutesAhead debe ser >= 10.\n${USAGE}`);
      await createRequest(args[0] ?? "", role(args[1]), minutes);
      break;
    }
    case "finalize":
      await finalizeRequest(args[0] ?? "", role(args[1]));
      break;
    case "cancel":
      await cancelRequest(args[0] ?? "", role(args[1]));
      break;
    default:
      throw new Error(USAGE);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

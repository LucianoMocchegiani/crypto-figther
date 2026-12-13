import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, output, TxBuilder } from "@meshsdk/core";
import { YaciDevnetProvider } from "./yaci-provider.js";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { MatchEscrowClaims, matchClaimDatumData, PLATFORM_TREASURY } from "./match-escrow.js";
import { chainTime } from "./settings.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function poll<T>(fn: () => Promise<T>, ready: (value: T) => boolean, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (ready(value)) return value;
    await wait(1_000);
  }
  throw new Error("Timed out waiting for Yaci indexer state");
}

(canRun ? describe : describe.skip)("match escrow on local Yaci", () => {
  it("initializes, funds, refunds, records agreed claims and settles", async () => {
    const provider = new YaciDevnetProvider(indexerUrl, adminUrl);
    const brewed = [MeshWallet.brew(), MeshWallet.brew()].map((key) => Array.isArray(key) ? key : String(key).split(" "));
    const wallets = brewed.map((words) => new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } }));
    await Promise.all(wallets.map((wallet) => wallet.init()));
    const addresses = await Promise.all(wallets.map((wallet) => wallet.getChangeAddress()));
    for (const address of addresses) {
      await provider.addressTopup(address, "10");
      await provider.addressTopup(address, "100");
      await poll(() => provider.fetchAddressUTxOs(address), (utxos) => utxos.length >= 2);
    }

    const network = await resolveNetwork({ network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: brewed[0] }, provider);
    const contract0 = new MatchEscrowClaims({ provider, network, wallet: wallets[0] });
    const contract1 = new MatchEscrowClaims({ provider, network, wallet: wallets[1] });
    const matchId = randomBytes(32).toString("hex");
    const fundingDeadline = await chainTime(provider) + 110_000;
    const terms = { player0: addresses[0], player1: addresses[1], treasury: PLATFORM_TREASURY, fundingDeadline };
    const init = await contract0.initialize({ matchId, ...terms, seat: 0 });
    await init.sign();
    await init.submit();
    await waitForTx(provider, init.txHash, contract0.address);
    const initialized = await contract0.findMatch(matchId);
    expect(initialized?.datum).toMatchObject({ reserveOwner: 0, deposited0: true, deposited1: false });
    expect(initialized?.utxo.output.plutusData).toBeTruthy();
    expect(BigInt(initialized!.utxo.output.amount[0].quantity)).toBe(3_300_000n);

    const deposit = await contract1.deposit(matchId, 1, terms);
    await deposit.sign();
    await deposit.submit();
    await waitForTx(provider, deposit.txHash, contract0.address);
    const funded = await contract0.findMatch(matchId);
    expect(funded?.datum).toMatchObject({ deposited0: true, deposited1: true, reserveOwner: 0 });
    expect(BigInt(funded!.utxo.output.amount[0].quantity)).toBe(6_300_000n);

    const cancel = await contract0.cancelByAgreement(matchId);
    await cancel.sign({ signers: wallets });
    await cancel.submit();
    await waitForTx(provider, cancel.txHash);
    expect(await contract0.findMatch(matchId)).toBeUndefined();

    const expiryId = randomBytes(32).toString("hex");
    const expiry = await chainTime(provider) + 30_000;
    const partial = await contract0.initialize({ matchId: expiryId, ...terms, fundingDeadline: expiry, seat: 0 });
    await partial.sign();
    await partial.submit();
    await waitForTx(provider, partial.txHash, contract0.address);
    await waitUntil(provider, expiry + 1_000);
    const refund = await contract1.refundFunding(expiryId);
    await refund.sign();
    await refund.submit();
    await waitForTx(provider, refund.txHash);
    expect(await contract0.findMatch(expiryId)).toBeUndefined();

    const claimId = randomBytes(32).toString("hex");
    const claimDeadline = await chainTime(provider) - 300_000;
    const claimDatum = {
      matchId: claimId,
      player0: addresses[0],
      player1: addresses[1],
      treasury: PLATFORM_TREASURY,
      reserveOwner: 0,
      deposited0: true,
      deposited1: true,
      fundingDeadline: claimDeadline,
      judgingStart: claimDeadline + 360_000,
      judgingDeadline: claimDeadline + 960_000,
      claim0: null,
      claim1: null,
    };
    const claimSeed = await new TxBuilder({ network, provider }).build([
      output({ address: contract0.address, value: [{ unit: "lovelace", quantity: "6300000" }], datum: { type: "inline", data: matchClaimDatumData(claimDatum) }, label: "testOnlyClaimEscrow" }),
    ], { payer: wallets[0] });
    await claimSeed.sign();
    await claimSeed.submit();
    await waitForTx(provider, claimSeed.txHash, contract0.address);
    await waitUntil(provider, claimDatum.judgingStart + 1_000);

    const claim0 = await contract0.claim(claimId, 0, { type: "winner", seat: 0 });
    await claim0.sign();
    await claim0.submit();
    await waitForTx(provider, claim0.txHash, contract0.address);
    const claim1 = await contract1.claim(claimId, 1, { type: "winner", seat: 0 });
    await claim1.sign();
    await claim1.submit();
    await waitForTx(provider, claim1.txHash, contract0.address);
    expect((await contract0.findMatch(claimId))?.datum).toMatchObject({
      claim0: { type: "winner", seat: 0 },
      claim1: { type: "winner", seat: 0 },
    });
    const agreedSettlement = await contract0.settle(claimId);
    await agreedSettlement.sign();
    await agreedSettlement.submit();
    await waitForTx(provider, agreedSettlement.txHash);
    expect(await contract0.findMatch(claimId)).toBeUndefined();

    const settleId = randomBytes(32).toString("hex");
    const pastDeadline = await chainTime(provider) - 1_000_000;
    const settleDatum = {
      matchId: settleId,
      player0: addresses[0],
      player1: addresses[1],
      treasury: PLATFORM_TREASURY,
      reserveOwner: 0,
      deposited0: true,
      deposited1: true,
      fundingDeadline: pastDeadline,
      judgingStart: pastDeadline + 360_000,
      judgingDeadline: pastDeadline + 960_000,
      claim0: null,
      claim1: null,
    };
    const seed = await new TxBuilder({ network, provider }).build([
      output({ address: contract0.address, value: [{ unit: "lovelace", quantity: "6300000" }], datum: { type: "inline", data: matchClaimDatumData(settleDatum) }, label: "testOnlySettledEscrow" }),
    ], { payer: wallets[0] });
    await seed.sign();
    await seed.submit();
    await waitForTx(provider, seed.txHash, contract0.address);

    const settlement = await contract0.settle(settleId);
    await settlement.sign();
    await settlement.submit();
    await waitForTx(provider, settlement.txHash);
    const outputs = await provider.fetchUTxOs(settlement.txHash);
    expect(outputs.some((utxo) => utxo.output.address === PLATFORM_TREASURY && BigInt(utxo.output.amount.find((asset) => asset.unit === "lovelace")?.quantity ?? "0") >= 1_000_000n)).toBe(true);
    expect(await contract0.findMatch(settleId)).toBeUndefined();
  }, 600_000);
});

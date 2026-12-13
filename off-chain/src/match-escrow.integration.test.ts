import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { deserializeAddress, MeshWallet, output, TxBuilder } from "@meshsdk/core";
import { YaciDevnetProvider } from "./yaci-provider.js";
import { describe, expect, it } from "vitest";

import { bundledBlueprint } from "./contract.js";
import { MatchEscrow, matchDatumData, PLATFORM_TREASURY } from "./match-escrow.js";
import { chainTime } from "./settings.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const localYaci = (() => {
  try { return ["localhost", "127.0.0.1", "::1", "yaci"].includes(new URL(indexerUrl).hostname); }
  catch { return false; }
})();
const hasMatchEscrow = bundledBlueprint?.validators.some(({ title, parameters }) => title.endsWith(".match_escrow.spend") && Array.isArray(parameters) && parameters.length === 1) ?? false;
const canRun = localYaci && hasMatchEscrow;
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
  it("funds, settles a server result, refunds on timeout, and keeps fees outside the escrow", async () => {
    const provider = new YaciDevnetProvider(indexerUrl, adminUrl);
    const brewed = [MeshWallet.brew(), MeshWallet.brew(), MeshWallet.brew()].map((key) => Array.isArray(key) ? key : String(key).split(" "));
    const wallets = brewed.map((words) => new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } }));
    await Promise.all(wallets.map((wallet) => wallet.init()));
    const addresses = await Promise.all(wallets.map((wallet) => wallet.getChangeAddress()));
    for (const address of addresses) {
      await provider.addressTopup(address, "10");
      await provider.addressTopup(address, "100");
      await poll(() => provider.fetchAddressUTxOs(address), (utxos) => utxos.length >= 2);
    }

    const network = await resolveNetwork({ network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: brewed[0] }, provider);
    const settlementKeyHash = deserializeAddress(addresses[2]).pubKeyHash!;
    const contracts = wallets.map((wallet) => new MatchEscrow({ provider, network, wallet, settlementKeyHash }));
    const [contract0, contract1, settlementContract] = contracts;
    const matchId = randomBytes(32).toString("hex");
    const fundingDeadline = await chainTime(provider) + 110_000;
    const terms = { player0: addresses[0], player1: addresses[1], treasury: PLATFORM_TREASURY, fundingDeadline };
    const init = await contract0.initialize({ matchId, ...terms, seat: 0 });
    await init.sign();
    await init.submit();
    await waitForTx(provider, init.txHash, contract0.address);
    expect(BigInt((await contract0.findMatch(matchId))!.utxo.output.amount[0].quantity)).toBe(3_300_000n);

    const deposit = await contract1.deposit(matchId, 1, terms);
    await deposit.sign();
    await deposit.submit();
    await waitForTx(provider, deposit.txHash, contract0.address);
    const funded = await contract0.findMatch(matchId);
    expect(funded?.datum).toMatchObject({ deposited0: true, deposited1: true, reserveOwner: 0 });
    expect(BigInt(funded!.utxo.output.amount[0].quantity)).toBe(6_300_000n);

    const cancel = await contract0.cancelByAgreement(matchId);
    await cancel.sign({ signers: wallets.slice(0, 2) });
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

    const reserveFor = (owner: number, seat: number) => owner === seat ? 300_000n : 0n;
    const amountAt = async (txHash: string, address: string) => (await provider.fetchUTxOs(txHash))
      .filter((utxo) => utxo.output.address === address)
      .reduce((sum, utxo) => sum + BigInt(utxo.output.amount.find((asset) => asset.unit === "lovelace")?.quantity ?? "0"), 0n);
    const seed = async (reserveOwner: 0 | 1, age = 300_000) => {
      const matchId = randomBytes(32).toString("hex");
      const fundingDeadline = await chainTime(provider) - age;
      const datum = {
        matchId,
        player0: addresses[0],
        player1: addresses[1],
        treasury: PLATFORM_TREASURY,
        reserveOwner,
        deposited0: true,
        deposited1: true,
        fundingDeadline,
        judgingStart: fundingDeadline + 360_000,
        judgingDeadline: fundingDeadline + 960_000,
      };
      const tx = await new TxBuilder({ network, provider }).build([
        output({ address: contract0.address, value: [{ unit: "lovelace", quantity: "6300000" }], datum: { type: "inline", data: matchDatumData(datum) }, label: "testOnlyEscrow" }),
      ], { payer: wallets[0] });
      await tx.sign();
      await tx.submit();
      await waitForTx(provider, tx.txHash, contract0.address);
      return { matchId, datum };
    };

    const winnerEscrow = await seed(0);
    await waitUntil(provider, winnerEscrow.datum.judgingStart + 1_000);
    const settlement = await settlementContract.settleServer(winnerEscrow.matchId, { type: "winner", seat: 0 });
    await settlement.sign();
    await settlement.submit();
    await waitForTx(provider, settlement.txHash);
    expect(await amountAt(settlement.txHash, addresses[0])).toBe(4_000_000n + reserveFor(0, 0));
    expect(await amountAt(settlement.txHash, addresses[1])).toBe(2_000_000n);
    expect(await settlementContract.findMatch(winnerEscrow.matchId)).toBeUndefined();

    const drawEscrow = await seed(1);
    await waitUntil(provider, drawEscrow.datum.judgingStart + 1_000);
    const draw = await settlementContract.settleServer(drawEscrow.matchId, { type: "draw" });
    await draw.sign();
    await draw.submit();
    await waitForTx(provider, draw.txHash);
    expect(await amountAt(draw.txHash, addresses[0])).toBe(3_000_000n);
    expect(await amountAt(draw.txHash, addresses[1])).toBe(3_000_000n + reserveFor(1, 1));

    const timeout = await seed(0, 1_000_000);
    await waitUntil(provider, timeout.datum.judgingDeadline + 1_000);
    const timedOut = await contract1.refundAfterTimeout(timeout.matchId);
    await timedOut.sign();
    await timedOut.submit();
    await waitForTx(provider, timedOut.txHash);
    expect(await amountAt(timedOut.txHash, addresses[0])).toBe(3_000_000n + reserveFor(0, 0));
    expect(await amountAt(timedOut.txHash, addresses[1])).toBe(3_000_000n);
    expect(await settlementContract.findMatch(timeout.matchId)).toBeUndefined();
  }, 600_000);
});

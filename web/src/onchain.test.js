import assert from "node:assert/strict";
import test from "node:test";
import { pubKeyAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { encodeLoanDatum } from "crypto-fighter-off-chain/lending";
import { activeLoanOffers, assertWalletUtxosOnChain, chainConfig, hasSharedWalletUtxo, submitMatchFunding } from "./onchain.js";

test("lists only funded, unexpired offer datums at the configured Preprod address", async () => {
  const scriptAddress = serializeAddressObj(pubKeyAddress("2".repeat(56)), 0);
  const lender = serializeAddressObj(pubKeyAddress("1".repeat(56)), 0);
  const stableUnit = "a".repeat(56) + "01";
  const makeUtxo = (datum, address = scriptAddress, quantity = "50000000") => ({ input: { txHash: "a".repeat(64), outputIndex: 0 }, output: { address, amount: [{ unit: stableUnit, quantity }], plutusData: serializeData(encodeLoanDatum(datum)) } });
  const offers = await activeLoanOffers([
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 1_000 }),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }, `${scriptAddress}x`),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }, scriptAddress, "49999999"),
  ], scriptAddress, stableUnit, 1_000);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].principal, 50_000_000n);
});

test("defaults to Preprod but preserves the local Yaci development provider", () => {
  assert.deepEqual(chainConfig({}), { localYaci: false, apiUrl: "/cardano-api/" });
  assert.deepEqual(chainConfig({ VITE_CARDANO_NETWORK: "local" }), { localYaci: true, apiUrl: "/yaci-api/" });
  assert.deepEqual(chainConfig({ VITE_CARDANO_NETWORK: "mainnet" }), { localYaci: false, apiUrl: "/cardano-api/" });
});

test("confirms wallet funds are indexed by the configured provider", () => {
  const walletUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  const chainUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  assert.equal(hasSharedWalletUtxo(walletUtxos, chainUtxos), true);
  assert.doesNotThrow(() => assertWalletUtxosOnChain(walletUtxos, chainUtxos));
  assert.throws(() => assertWalletUtxosOnChain([], chainUtxos), /wallet conectada no tiene UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, []), /Preprod no encuentra UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, [{ input: { txHash: "other", outputIndex: 0 } }]), /UTxOs distintos/);
});

test("rejects mainnet wallet IDs before contacting Preprod or signing", async () => {
  const mainnetWallet = { getNetworkId: async () => 1 };
  await assert.rejects(submitMatchFunding(mainnetWallet, {}, 0), /wallets en una red testnet/);
});

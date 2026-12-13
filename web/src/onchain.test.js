import assert from "node:assert/strict";
import test from "node:test";
import { assertWalletUtxosOnChain, chainConfig, hasSharedWalletUtxo, submitMatchFunding } from "./onchain.js";

test("defaults to Preprod but preserves the local Yaci development provider", () => {
  assert.deepEqual(chainConfig({}), { localYaci: false, apiUrl: "/cardano-api/" });
  assert.deepEqual(chainConfig({ VITE_CARDANO_NETWORK: "local" }), { localYaci: true, apiUrl: "/yaci-api/" });
  assert.deepEqual(chainConfig({ VITE_CARDANO_NETWORK: "mainnet" }), { localYaci: false, apiUrl: "/cardano-api/" });
});

test("confirms wallet funds are indexed by the configured Preprod provider", () => {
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

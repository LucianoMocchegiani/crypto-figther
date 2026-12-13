import assert from "node:assert/strict";
import test from "node:test";
import { assertWalletUtxosOnChain, hasSharedWalletUtxo, submitMatchFunding } from "./onchain.js";

test("confirms wallet funds are indexed by the same local Yaci instance", () => {
  const walletUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  const chainUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  assert.equal(hasSharedWalletUtxo(walletUtxos, chainUtxos), true);
  assert.doesNotThrow(() => assertWalletUtxosOnChain(walletUtxos, chainUtxos));
  assert.throws(() => assertWalletUtxosOnChain([], chainUtxos), /wallet conectada no tiene UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, []), /Yaci local no encuentra UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, [{ input: { txHash: "other", outputIndex: 0 } }]), /UTxOs distintos/);
});

test("rejects mainnet wallet IDs before contacting Yaci or signing", async () => {
  const mainnetWallet = { getNetworkId: async () => 1 };
  await assert.rejects(submitMatchFunding(mainnetWallet, {}, 0), /wallets en una red testnet/);
});

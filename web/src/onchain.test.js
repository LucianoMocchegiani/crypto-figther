import assert from "node:assert/strict";
import test from "node:test";
import { hasSharedWalletUtxo } from "./onchain.js";

test("requires a wallet UTxO to also exist on the configured Yaci chain", () => {
  const walletUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  assert.equal(hasSharedWalletUtxo(walletUtxos, [{ input: { txHash: "abc", outputIndex: 0 } }]), true);
  assert.equal(hasSharedWalletUtxo(walletUtxos, [{ input: { txHash: "other", outputIndex: 0 } }]), false);
});

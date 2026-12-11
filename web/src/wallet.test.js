import assert from "node:assert/strict";
import test from "node:test";
import { availableWallets, connectWallet, networkName } from "./wallet.js";

test("discovers only injected wallets exposing CIP-30 enable", () => {
  const wallets = availableWallets({
    lace: { name: "Lace", enable() {} },
    invalid: { name: "Not a wallet" },
  });
  assert.deepEqual(wallets.map(({ id, name }) => ({ id, name })), [{ id: "lace", name: "Lace" }]);
});

test("connects and reads network without requesting a signature or transaction", async () => {
  const calls = [];
  const connected = await connectWallet({
    name: "Test wallet",
    async enable() {
      calls.push("enable");
      return { async getNetworkId() { calls.push("network"); return 0; }, signData() { calls.push("sign"); } };
    },
  });
  assert.equal(connected.name, "Test wallet");
  assert.equal(connected.networkId, 0);
  assert.deepEqual(calls, ["enable", "network"]);
  assert.match(networkName(0), /no distingue Preview\/Preprod\/Yaci local/);
  assert.equal(networkName(1), "Mainnet");
  assert.equal(networkName(42), "Red 42 no reconocida");
});

test("rejects missing and invalid CIP-30 network APIs", async () => {
  await assert.rejects(connectWallet({}), /no ofrece conexión CIP-30/);
  await assert.rejects(connectWallet({ enable: async () => ({}) }), /no implementa getNetworkId/);
  await assert.rejects(connectWallet({ enable: async () => ({ getNetworkId: async () => -1 }) }), /red inválida/);
});

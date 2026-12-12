import assert from "node:assert/strict";
import test from "node:test";
import { availableWallets, connectWallet, networkName, signMessage } from "./wallet.js";

const withWallet = async (api, run) => {
  const previousWindow = globalThis.window;
  const previousCardano = globalThis.cardano;
  const cardano = { test: { name: "Test wallet", enable: async () => api } };
  globalThis.window = { cardano };
  globalThis.cardano = cardano;
  try { await run(); } finally { globalThis.window = previousWindow; globalThis.cardano = previousCardano; }
};

test("discovers only injected wallets exposing CIP-30 enable", () => {
  const wallets = availableWallets({
    lace: { name: "Lace", enable() {} },
    invalid: { name: "Not a wallet" },
  });
  assert.deepEqual(wallets.map(({ id, name }) => ({ id, name })), [{ id: "lace", name: "Lace" }]);
});

test("connects through Mesh BrowserWallet without signing or submitting", async () => {
  const calls = [];
  await withWallet({
    async getNetworkId() { calls.push("network"); return 0; },
    signData() { calls.push("sign"); },
  }, async () => {
    const connected = await connectWallet("test");
    assert.equal(connected.name, "Test wallet");
    assert.equal(connected.networkId, 0);
    assert.ok(connected.api);
  });
  assert.deepEqual(calls, ["network"]);
  assert.match(networkName(0), /no distingue Preview\/Preprod\/Yaci local/);
  assert.equal(networkName(1), "Mainnet");
  assert.equal(networkName(42), "Red 42 no reconocida");
});

test("signs UTF-8 authentication messages through CIP-30 signData", async () => {
  const calls = [];
  const proof = await signMessage({ walletInstance: {
    async getChangeAddress() { calls.push("address"); return "addr_test"; },
    async signData(address, payload) { calls.push([address, payload]); return { key: "key", signature: "signature" }; },
  } }, "test");
  assert.deepEqual(calls, ["address", ["addr_test", "74657374"]]);
  assert.deepEqual(proof, { key: "key", signature: "signature" });
  await assert.rejects(signMessage({}, "test"), /no ofrece signData/);
});

test("provides process and Buffer browser shims before loading Mesh", async () => {
  const previousProcess = globalThis.process;
  const previousBuffer = globalThis.Buffer;
  globalThis.process = undefined;
  globalThis.Buffer = undefined;
  try {
    await withWallet({ getNetworkId: async () => 0 }, async () => {
      await connectWallet("test");
      assert.equal(globalThis.process.browser, true);
      assert.equal(globalThis.Buffer.from("ok").toString(), "ok");
    });
  } finally {
    globalThis.process = previousProcess;
    globalThis.Buffer = previousBuffer;
  }
});

test("rejects missing and invalid CIP-30 network APIs", async () => {
  await assert.rejects(connectWallet("missing"), /no ofrece conexión CIP-30/);
  await withWallet({}, async () => assert.rejects(connectWallet("test"), /no implementa getNetworkId/));
  await withWallet({ getNetworkId: async () => -1 }, async () => assert.rejects(connectWallet("test"), /red inválida/));
});

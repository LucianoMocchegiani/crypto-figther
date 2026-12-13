import assert from "node:assert/strict";
import test from "node:test";

import { createLendingUI, formatUnits, parseUnits } from "./lending.js";

test("lending amount fields convert decimal text without floating-point loss", () => {
  assert.equal(parseUnits("12.340001"), 12_340_001n);
  assert.equal(parseUnits("5", 2), 500n);
  assert.equal(formatUnits(12_340_000n), "12.34");
  assert.equal(formatUnits(500n, 2), "5");
});

test("lending amount fields reject ambiguous, negative, and over-precision values", () => {
  for (const value of ["-1", "1e3", "01", "1.0000001", ""]) assert.throws(() => parseUnits(value), RangeError);
  assert.throws(() => parseUnits("1", -1), TypeError);
});

function lendingHarness() {
  const nodes = new Map();
  const node = (id, value = "") => {
    const valueNode = { value, textContent: "", disabled: false, handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; } };
    nodes.set(id, valueNode);
    return valueNode;
  };
  const form = node("#loan-open-form");
  form.values = { collateral: "100", principal: "35", interest: "5", duration: "30" };
  form.querySelector = () => node("#submit");
  for (const id of ["#loan-price", "#loan-price-age", "#loan-repayment", "#loan-message", "#loan-state", "#loan-debt", "#loan-collateral", "#loan-ltv", "#loan-repay", "#loan-repay-all", "#loan-liquidate", "#loan-offers", "#loan-offers-status", "#loan-wallet-status", "#loan-wallet-connect", "#loan-refresh-offers"]) node(id, id === "#loan-price" ? "1" : id === "#loan-price-age" ? "0" : "1");
  const root = {
    querySelector: (selector) => nodes.get(selector),
    querySelectorAll: () => [nodes.get("#loan-price"), nodes.get("#loan-price-age")],
  };
  return { form, nodes, root };
}

function withFormData(run) {
  const original = globalThis.FormData;
  globalThis.FormData = class { constructor(form) { this.values = form.values; } get(name) { return this.values[name]; } };
  try { run(); } finally { globalThis.FormData = original; }
}

test("hub lending UI opens a local loan and delegates liquidation to the simulator", () => withFormData(() => {
  const { form, nodes, root } = lendingHarness();
  createLendingUI(root);
  form.handlers.submit({ preventDefault() {} });
  assert.equal(nodes.get("#loan-state").textContent, "Abierto · simulación");
  assert.match(nodes.get("#loan-debt").textContent, /^35 stablecoin/);
  nodes.get("#loan-price").value = "0.55";
  nodes.get("#loan-liquidate").handlers.click();
  assert.match(nodes.get("#loan-message").textContent, /Liquidación parcial simulada/);
}));

test("hub lending UI surfaces stale mock-price rejection without opening a loan", () => withFormData(() => {
  const { form, nodes, root } = lendingHarness();
  nodes.get("#loan-price-age").value = "6";
  createLendingUI(root);
  form.handlers.submit({ preventDefault() {} });
  assert.match(nodes.get("#loan-message").textContent, /stale/);
  assert.equal(nodes.get("#loan-state").textContent, "Sin préstamo");
}));

test("lending reuses the combat wallet dialog and warns that CIP-30 cannot identify Preprod", () => {
  const { nodes, root } = lendingHarness();
  let connected = 0;
  let wallet = null;
  const ui = createLendingUI(root, { getWallet: () => wallet, onConnectWallet: () => connected++ });
  nodes.get("#loan-wallet-connect").handlers.click();
  assert.equal(connected, 1);
  wallet = { name: "Test wallet", networkId: 0 };
  ui.syncWallet();
  assert.match(nodes.get("#loan-wallet-status").textContent, /no distingue Preprod/);
  wallet.networkId = 1;
  ui.syncWallet();
  assert.match(nodes.get("#loan-wallet-status").textContent, /mainnet/);
});

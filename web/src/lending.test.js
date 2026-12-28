import assert from "node:assert/strict";
import test from "node:test";

import { createLendingUI, describeLendingError, formatUnits, originationFee, parseOfferTerms, parseUnits } from "./lending.js";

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

test("lender offer terms use exact units and reject repayment below principal or invalid expiry", () => {
  const terms = parseOfferTerms({ get: (key) => ({ principal: "50.125", repayment: "52.5", duration: "30" })[key] }, 1_000);
  assert.deepEqual(terms, { principal: 50_125_000n, repayment: 52_500_000n, dueAt: 2_592_001_000 });
  assert.throws(() => parseOfferTerms({ get: (key) => ({ principal: "50", repayment: "49", duration: "30" })[key] }), /no puede ser menor/);
  assert.throws(() => parseOfferTerms({ get: (key) => ({ principal: "50", repayment: "52", duration: "0" })[key] }), /1 a 365 días/);
});

test("origination fee is 1% and the coin-selection shortfall message names the missing stablecoin", () => {
  assert.equal(originationFee(500_000_000n), 5_000_000n);
  const raw = new Error("4999400 of 11c93226aabf1e9157620857d9ac013ba111680bd837f62a7ca902140014df10745553444d are missing: the transaction takes 505000000, and 500000600 are available");
  const message = describeLendingError(raw, 500_000_000n);
  assert.match(message, /Faltan 4\.9994 stablecoin/);
  assert.match(message, /fee de originación \(1 % del principal: 5\)/);
  assert.match(describeLendingError(new Error("the ledger refused the transaction")), /Recargá la página/);
  assert.equal(describeLendingError(new Error("otra cosa")), "otra cosa");
});

function fakeElement() {
  return { children: [], handlers: {}, disabled: false, setAttribute(name, value) { this[name] = value; }, addEventListener(type, handler) { this.handlers[type] = handler; }, append(...children) { this.children.push(...children); }, replaceChildren(...children) { this.children = children; } };
}

function lendingHarness() {
  const nodes = new Map();
  const node = (id, value = "") => {
    const valueNode = { value, textContent: "", disabled: false, handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; }, setAttribute(name, value) { this[name] = value; } };
    nodes.set(id, valueNode);
    return valueNode;
  };
  const form = node("#loan-open-form");
  form.values = { collateral: "100", principal: "35", interest: "5", duration: "30" };
  form.querySelector = () => node("#simulator-submit");
  const offerForm = node("#loan-create-offer-form");
  offerForm.values = { principal: "50", repayment: "52.5", duration: "30" };
  offerForm.querySelector = () => node("#offer-submit");
  for (const id of ["#loan-price", "#loan-price-age", "#loan-repayment", "#loan-message", "#loan-state", "#loan-debt", "#loan-collateral", "#loan-ltv", "#loan-repay", "#loan-repay-all", "#loan-liquidate", "#loan-offers", "#loan-offers-status", "#loan-setup-status", "#loan-create-message", "#loan-wallet-status", "#loan-wallet-connect", "#loan-refresh-offers"]) node(id, id === "#loan-price" ? "1" : id === "#loan-price-age" ? "0" : "1");
  Object.assign(nodes.get("#loan-offers"), fakeElement());
  const root = {
    querySelector: (selector) => nodes.get(selector),
    querySelectorAll: () => [nodes.get("#loan-price"), nodes.get("#loan-price-age")],
  };
  return { form, nodes, root };
}

async function withFormData(run) {
  const original = globalThis.FormData;
  globalThis.FormData = class { constructor(form) { this.values = form.values; } get(name) { return this.values[name]; } };
  try { await run(); } finally { globalThis.FormData = original; }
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
  const ui = createLendingUI(root, { getWallet: () => wallet, onConnectWallet: () => connected++, loadOffers: async () => [] });
  nodes.get("#loan-wallet-connect").handlers.click();
  assert.equal(connected, 1);
  wallet = { name: "Test wallet", networkId: 0 };
  ui.syncWallet();
  assert.match(nodes.get("#loan-wallet-status").textContent, /fondos y red contra Preprod/);
  wallet.networkId = 1;
  ui.syncWallet();
  assert.match(nodes.get("#loan-wallet-status").textContent, /mainnet/);
});

test("lender can submit a confirmed offer through the wallet callback and sees its transaction", async () => withFormData(async () => {
  const { nodes, root } = lendingHarness();
  let submitted;
  const wallet = { name: "Test wallet", networkId: 0, api: {} };
  createLendingUI(root, {
    getWallet: () => wallet,
    loadOffers: async () => { throw new Error("indexer unavailable"); },
    getSetupStatus: () => ({ ready: true, message: "configured" }),
    confirmAction: () => true,
    createOffer: async (_api, terms) => { submitted = terms; return "a".repeat(64); },
  });
  await nodes.get("#loan-create-offer-form").handlers.submit({ preventDefault() {} });
  assert.equal(submitted.principal, 50_000_000n);
  assert.equal(submitted.repayment, 52_500_000n);
  assert.ok(submitted.dueAt > Date.now() + 29 * 86_400_000);
  assert.match(nodes.get("#loan-create-message").textContent, /Oferta enviada · tx a{64}/);
}));

test("borrower can accept someone else's offer through the oracle co-signer", async () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: fakeElement };
  try {
    const { nodes, root } = lendingHarness();
    const lender = "addr_test1lender";
    const borrower = "addr_test1borrower";
    const utxo = { input: { txHash: "b".repeat(64), outputIndex: 0 } };
    const wallet = { name: "Test wallet", networkId: 0, api: { getChangeAddress: async () => borrower } };
    let accepted;
    const ui = createLendingUI(root, {
      getWallet: () => wallet,
      loadOffers: async () => [{ lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: Date.now() + 86_400_000, utxo }],
      getSetupStatus: () => ({ ready: true, message: "configured" }),
      confirmAction: () => true,
      acceptOffer: async (_api, offerUtxo, collateral) => { accepted = { offerUtxo, collateral }; return "d".repeat(64); },
    });
    await ui.refreshOffers();
    const card = nodes.get("#loan-offers").children[0];
    assert.equal(card.children[4].textContent, "Aceptar oferta");
    card.children[3].value = "150";
    await card.children[4].handlers.click();
    assert.equal(accepted.offerUtxo, utxo);
    assert.equal(accepted.collateral, 150_000_000n);
    assert.match(nodes.get("#loan-create-message").textContent, /Oferta aceptada · tx d{64}/);
  } finally { globalThis.document = originalDocument; }
});

test("lender can cancel only their own offer after confirming in the wallet flow", async () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: fakeElement };
  try {
    const { nodes, root } = lendingHarness();
    const lender = "addr_test1lender";
    const utxo = { input: { txHash: "b".repeat(64), outputIndex: 0 } };
    const wallet = { name: "Test wallet", networkId: 0, api: { getChangeAddress: async () => lender } };
    let cancelled;
    const ui = createLendingUI(root, {
      getWallet: () => wallet,
      loadOffers: async () => [{ lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: Date.now() + 86_400_000, utxo }],
      getSetupStatus: () => ({ ready: true, message: "configured" }),
      confirmAction: () => true,
      cancelOffer: async (_api, offerUtxo) => { cancelled = offerUtxo; return "c".repeat(64); },
    });
    await ui.refreshOffers();
    const cancelButton = nodes.get("#loan-offers").children[0].children[3];
    await cancelButton.handlers.click();
    assert.equal(cancelled, utxo);
    assert.match(nodes.get("#loan-create-message").textContent, /Cancelación enviada · tx c{64}/);
  } finally { globalThis.document = originalDocument; }
});

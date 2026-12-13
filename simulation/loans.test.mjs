import assert from "node:assert/strict";
import test from "node:test";

import { LOAN_RULES, liquidateLoan, loanDebt, openLoan, repayLoan } from "./loans.mjs";

const ada = (amount) => BigInt(amount) * LOAN_RULES.lovelacePerAda;
const stable = (amount) => BigInt(amount) * LOAN_RULES.stableUnitsPerCoin;
const price = (stableUnitsPerAda, observedAt = 0) => ({ stableUnitsPerAda: BigInt(stableUnitsPerAda), observedAt });
const open = (options = {}) => openLoan({
  principal: stable(35),
  collateralLovelace: ada(100),
  durationSeconds: 100,
  now: 0,
  price: price(LOAN_RULES.stableUnitsPerCoin),
  ...options,
});

test("opens only at or below 40% projected LTV and rejects stale or future test prices", () => {
  assert.equal(open().outstandingPrincipal, stable(35));
  assert.throws(() => open({ principal: stable(41) }), /opening LTV/);
  assert.throws(() => open({ principal: stable(35), interestBps: 2_000 }), /including term interest/);
  assert.throws(() => open({ now: 301, price: price(LOAN_RULES.stableUnitsPerCoin, 0) }), /stale/);
  assert.throws(() => open({ now: 1, price: price(LOAN_RULES.stableUnitsPerCoin, 2) }), /future-dated/);
});

test("accrues simple interest over the term and repays without needing a price", () => {
  const loan = open({ principal: stable(50), collateralLovelace: ada(150), interestBps: 1_000, durationSeconds: 10 });
  assert.equal(loanDebt(loan, 5), 52_500_000n);
  const partial = repayLoan(loan, stable(1), 5);
  assert.equal(partial.debtRemaining, 51_500_000n);
  assert.equal(loanDebt(loan, 10), stable(54));
  const close = repayLoan(loan, stable(54), 10);
  assert.equal(close.status, "repaid");
  assert.equal(close.adaReturned, ada(150));
});

test("activates liquidation at 60% and full close at 75% LTV boundaries", () => {
  const threshold = open({ principal: stable(52), collateralLovelace: ada(140), price: price(1_100_000) });
  assert.throws(() => liquidateLoan(threshold, { price: price(650_000), now: 1 }), /below the liquidation threshold/);
  assert.equal(liquidateLoan(threshold, { price: price(600_000), now: 2 }).kind, "partial");

  const full = open({ principal: stable(30) });
  assert.equal(liquidateLoan(full, { price: price(400_000), now: 1 }).kind, "full");
});

test("partial liquidation targets 50% LTV and caps each call at half the debt", () => {
  const loan = open();
  const result = liquidateLoan(loan, { price: price(500_000), now: 1 });
  assert.equal(result.kind, "partial");
  assert.ok(result.stablePaid * 2n <= stable(35));
  assert.ok(result.adaToLiquidator > 0n);
  const postValue = loan.collateralLovelace * 500_000n / LOAN_RULES.lovelacePerAda;
  assert.ok(result.debtRemaining * 10_000n <= postValue * 6_000n);
  assert.equal(result.lenderLoss, 0n);
  assert.equal(liquidateLoan(loan, { price: price(450_000), now: 2 }).kind, "partial");
});

test("rejects healthy or stale-price liquidation but permits repayment", () => {
  const healthy = open();
  assert.throws(() => liquidateLoan(healthy, { price: price(LOAN_RULES.stableUnitsPerCoin), now: 1 }), /below the liquidation threshold/);
  const stale = open();
  assert.throws(() => liquidateLoan(stale, { price: price(500_000, 0), now: 301 }), /stale/);
  assert.equal(repayLoan(stale, stable(1), 301).debtRemaining, stable(34));
});

test("full liquidation after the grace period returns surplus or records uncovered lender loss", () => {
  const solvent = open({ interestBps: 1_000, durationSeconds: 100 });
  const excess = liquidateLoan(solvent, { price: price(LOAN_RULES.stableUnitsPerCoin, 86_500), now: 86_500 });
  assert.equal(excess.kind, "full");
  assert.equal(excess.stablePaid, 38_500_000n);
  assert.equal(excess.lenderLoss, 0n);
  assert.ok(excess.adaReturned > 0n);

  const insolvent = open();
  const loss = liquidateLoan(insolvent, { price: price(350_000), now: 1 });
  assert.equal(loss.kind, "full");
  assert.equal(loss.adaToLiquidator, ada(100));
  assert.ok(loss.lenderLoss > 0n);
  assert.equal(insolvent.status, "liquidated");
});

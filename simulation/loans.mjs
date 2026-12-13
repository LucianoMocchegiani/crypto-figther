// Laboratory-only loan reference model; integer units and mock price data are not production protocol constants.
export const LOAN_RULES = Object.freeze({
  lovelacePerAda: 1_000_000n,
  stableUnitsPerCoin: 1_000_000n,
  maxOpenLtvBps: 4_000n,
  partialLiquidationLtvBps: 6_000n,
  fullLiquidationLtvBps: 7_500n,
  targetLtvBps: 5_000n,
  liquidatorBonusBps: 1_000n,
  maxPartialRepaymentBps: 5_000n,
  graceSeconds: 86_400,
  maxPriceAgeSeconds: 300,
});

const BPS = 10_000n;
const BPS_SQUARED = BPS * BPS;
const min = (a, b) => a < b ? a : b;
const ceilDiv = (a, b) => (a + b - 1n) / b;

function requireAmount(value, name) {
  if (typeof value !== "bigint" || value <= 0n) throw new RangeError(`${name} must be a positive bigint`);
}

function requireTime(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative safe integer`);
}

function validatePrice(price, now, maxAgeSeconds) {
  if (!price || typeof price.stableUnitsPerAda !== "bigint" || price.stableUnitsPerAda <= 0n) {
    throw new TypeError("price must contain a positive stableUnitsPerAda bigint");
  }
  requireTime(price.observedAt, "price.observedAt");
  requireTime(now, "now");
  if (price.observedAt > now || now - price.observedAt > maxAgeSeconds) throw new RangeError("price is future-dated or stale");
  return price.stableUnitsPerAda;
}

function collateralValue(collateralLovelace, price) {
  return collateralLovelace * price / LOAN_RULES.lovelacePerAda;
}

function debtAt(loan, now) {
  requireTime(now, "now");
  if (now < loan.lastAccruedAt) throw new RangeError("time cannot move backwards");
  const accruedUntil = Math.min(now, loan.dueAt);
  const elapsed = BigInt(Math.max(0, accruedUntil - loan.lastAccruedAt));
  const interestDenominator = BPS * BigInt(loan.termSeconds);
  const interestNumerator = loan.outstandingPrincipal * loan.interestBps * elapsed + loan.interestRemainder;
  const addedInterest = interestNumerator / interestDenominator;
  return loan.outstandingPrincipal + loan.accruedInterest + addedInterest;
}

function accrue(loan, now) {
  const debt = debtAt(loan, now);
  const accruedUntil = Math.min(now, loan.dueAt);
  const elapsed = BigInt(Math.max(0, accruedUntil - loan.lastAccruedAt));
  const denominator = BPS * BigInt(loan.termSeconds);
  const numerator = loan.outstandingPrincipal * loan.interestBps * elapsed + loan.interestRemainder;
  loan.accruedInterest += numerator / denominator;
  loan.interestRemainder = numerator % denominator;
  loan.lastAccruedAt = accruedUntil;
  return debt;
}

function applyPayment(loan, amount) {
  const interestPaid = min(amount, loan.accruedInterest);
  loan.accruedInterest -= interestPaid;
  loan.outstandingPrincipal -= amount - interestPaid;
}

function ltvReached(debt, value, thresholdBps) {
  return value === 0n || debt * BPS >= value * thresholdBps;
}

function adaForStablePayment(amount, price) {
  return ceilDiv(amount * (BPS + LOAN_RULES.liquidatorBonusBps) * LOAN_RULES.lovelacePerAda, price * BPS);
}

function maxPaymentForCollateral(collateral, price) {
  return collateral * price * BPS / (LOAN_RULES.lovelacePerAda * (BPS + LOAN_RULES.liquidatorBonusBps));
}

export function openLoan({ principal, collateralLovelace, interestBps = 0, durationSeconds, now, price, graceSeconds = LOAN_RULES.graceSeconds, maxPriceAgeSeconds = LOAN_RULES.maxPriceAgeSeconds }) {
  requireAmount(principal, "principal");
  requireAmount(collateralLovelace, "collateralLovelace");
  requireTime(now, "now");
  requireTime(durationSeconds, "durationSeconds");
  requireTime(graceSeconds, "graceSeconds");
  requireTime(maxPriceAgeSeconds, "maxPriceAgeSeconds");
  if (durationSeconds === 0) throw new RangeError("durationSeconds must be positive");
  if (!Number.isSafeInteger(interestBps) || interestBps < 0 || interestBps > Number(BPS)) throw new RangeError("interestBps must be between 0 and 10000");
  const quote = validatePrice(price, now, maxPriceAgeSeconds);
  const value = collateralValue(collateralLovelace, quote);
  const maxTermDebt = principal + principal * BigInt(interestBps) / BPS;
  if (maxTermDebt * BPS > value * LOAN_RULES.maxOpenLtvBps) throw new RangeError("opening LTV including term interest exceeds 40%");

  return {
    status: "open",
    collateralLovelace,
    outstandingPrincipal: principal,
    accruedInterest: 0n,
    interestRemainder: 0n,
    interestBps: BigInt(interestBps),
    openedAt: now,
    lastAccruedAt: now,
    dueAt: now + durationSeconds,
    termSeconds: durationSeconds,
    graceSeconds,
    maxPriceAgeSeconds,
  };
}

export function loanDebt(loan, now) {
  if (loan.status !== "open") return 0n;
  return debtAt(loan, now);
}

export function repayLoan(loan, amount, now) {
  if (loan.status !== "open") throw new RangeError("loan is not open");
  requireAmount(amount, "amount");
  const debt = accrue(loan, now);
  if (amount > debt) throw new RangeError("repayment exceeds debt");
  applyPayment(loan, amount);
  const closed = loan.outstandingPrincipal === 0n && loan.accruedInterest === 0n;
  if (closed) loan.status = "repaid";
  return {
    stablePaid: amount,
    adaReturned: closed ? loan.collateralLovelace : 0n,
    debtRemaining: loan.outstandingPrincipal + loan.accruedInterest,
    status: loan.status,
  };
}

export function liquidateLoan(loan, { price, now }) {
  if (loan.status !== "open") throw new RangeError("loan is not open");
  const quote = validatePrice(price, now, loan.maxPriceAgeSeconds);
  const debt = accrue(loan, now);
  const value = collateralValue(loan.collateralLovelace, quote);
  const overdue = now >= loan.dueAt + loan.graceSeconds;
  const full = overdue || ltvReached(debt, value, LOAN_RULES.fullLiquidationLtvBps);
  if (!full && !ltvReached(debt, value, LOAN_RULES.partialLiquidationLtvBps)) {
    throw new RangeError("position is below the liquidation threshold");
  }

  if (full) {
    const stablePaid = min(debt, maxPaymentForCollateral(loan.collateralLovelace, quote));
    if (stablePaid === 0n) throw new RangeError("collateral cannot support a liquidator payment");
    const adaToLiquidator = stablePaid === debt
      ? adaForStablePayment(stablePaid, quote)
      : loan.collateralLovelace;
    const adaReturned = loan.collateralLovelace - adaToLiquidator;
    const lenderLoss = debt - stablePaid;
    loan.collateralLovelace = 0n;
    loan.outstandingPrincipal = 0n;
    loan.accruedInterest = 0n;
    loan.status = "liquidated";
    return { kind: "full", stablePaid, adaToLiquidator, adaReturned, lenderLoss, debtRemaining: 0n, status: loan.status };
  }

  const numerator = debt * BPS_SQUARED - LOAN_RULES.targetLtvBps * BPS * value;
  const denominator = BPS_SQUARED - LOAN_RULES.targetLtvBps * (BPS + LOAN_RULES.liquidatorBonusBps);
  const targetPayment = ceilDiv(numerator, denominator);
  const maxPartialPayment = debt * LOAN_RULES.maxPartialRepaymentBps / BPS;
  const stablePaid = min(targetPayment, min(maxPartialPayment, maxPaymentForCollateral(loan.collateralLovelace, quote)));
  if (stablePaid === 0n) throw new RangeError("partial liquidation rounds to zero");
  const adaToLiquidator = adaForStablePayment(stablePaid, quote);
  if (adaToLiquidator > loan.collateralLovelace) throw new RangeError("partial liquidation exceeds collateral");

  applyPayment(loan, stablePaid);
  loan.collateralLovelace -= adaToLiquidator;
  return {
    kind: "partial",
    stablePaid,
    adaToLiquidator,
    adaReturned: 0n,
    lenderLoss: 0n,
    debtRemaining: loan.outstandingPrincipal + loan.accruedInterest,
    status: loan.status,
  };
}

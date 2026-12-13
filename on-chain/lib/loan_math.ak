// Integer arithmetic shared by the local lending validator and its tests.
pub const lovelace_per_ada = 1_000_000
pub const bps = 10_000
pub const max_open_ltv_bps = 5_000
pub const partial_ltv_bps = 6_500
pub const full_ltv_bps = 8_000
pub const target_ltv_bps = 5_500
pub const liquidator_bonus_bps = 500
pub const max_partial_payment_bps = 5_000

fn min(a: Int, b: Int) -> Int {
  if a < b { a } else { b }
}

fn ceil_div(numerator: Int, denominator: Int) -> Int {
  (numerator + denominator - 1) / denominator
}

pub fn ltv_reached(debt: Int, collateral_lovelace: Int, price: Int, threshold_bps: Int) -> Bool {
  price > 0 && debt * bps * lovelace_per_ada >= collateral_lovelace * price * threshold_bps
}

pub fn ltv_at_most(debt: Int, collateral_lovelace: Int, price: Int, threshold_bps: Int) -> Bool {
  price > 0 && debt * bps * lovelace_per_ada <= collateral_lovelace * price * threshold_bps
}


pub fn max_payment_for_collateral(collateral_lovelace: Int, price: Int) -> Int {
  collateral_lovelace * price * bps / (lovelace_per_ada * (bps + liquidator_bonus_bps))
}

pub fn ada_for_payment(stable_paid: Int, price: Int) -> Int {
  ceil_div(stable_paid * (bps + liquidator_bonus_bps) * lovelace_per_ada, price * bps)
}

pub fn partial_target_payment(debt: Int, collateral_lovelace: Int, price: Int) -> Int {
  let value = collateral_lovelace * price / lovelace_per_ada
  let numerator = debt * bps * bps - target_ltv_bps * bps * value
  let denominator = bps * bps - target_ltv_bps * (bps + liquidator_bonus_bps)
  ceil_div(numerator, denominator)
}

pub fn partial_payment(debt: Int, collateral_lovelace: Int, price: Int) -> Int {
  min(
    partial_target_payment(debt, collateral_lovelace, price),
    min(debt * max_partial_payment_bps / bps, max_payment_for_collateral(collateral_lovelace, price)),
  )
}

test opening_at_50_percent_ltv_is_allowed() {
  !ltv_reached(500_000_000, 1_000_000_000, 1_000_000, max_open_ltv_bps + 1)
}

test exactly_65_percent_is_liquidatable() {
  ltv_reached(650_000_000, 1_000_000_000, 1_000_000, partial_ltv_bps)
}

test below_65_percent_is_not_liquidatable() {
  !ltv_reached(649_999_999, 1_000_000_000, 1_000_000, partial_ltv_bps)
}

test exactly_80_percent_allows_full_liquidation() {
  ltv_reached(800_000_000, 1_000_000_000, 1_000_000, full_ltv_bps)
}

test liquidator_payment_never_exceeds_supported_collateral() {
  let collateral = 1_000_000_000
  let price = 1_000_000
  let paid = max_payment_for_collateral(collateral, price)
  ada_for_payment(paid, price) <= collateral
}

test partial_payment_is_limited_to_half_the_debt() {
  partial_payment(700_000_000, 1_000_000_000, 1_000_000) <= 350_000_000
}

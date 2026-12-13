use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, Input, Output, OutputReference, Transaction, placeholder}
use helpers.{mock_settings_input, test_settings_policy, test_settings_token_name}
use loan_math
use protocol_settings

const grace_ms = 86_400_000
const max_price_age_ms = 300_000
const state_reserve = 2_000_000

pub type LoanDatum {
  Offer {
    lender: Address,
    principal: Int,
    repayment: Int,
    due_at: Int,
  }
  Active {
    lender: Address,
    borrower: Address,
    debt: Int,
    collateral: Int,
    due_at: Int,
  }
}

pub type PriceDatum {
  PriceDatum { stable_units_per_ada: Int, observed_at: Int }
}

pub type Action {
  CancelOffer
  Open(Address)
  Repay(Int)
  Liquidate(Address)
}

fn is_key_address(addr: Address) -> Bool {
  when addr.payment_credential is {
    VerificationKey(_) -> True
    _ -> False
  }
}

fn signed_by(addr: Address, signatories: List<VerificationKeyHash>) -> Bool {
  when addr.payment_credential is {
    VerificationKey(key_hash) -> list.has(signatories, key_hash)
    _ -> False
  }
}

fn lovelace_to(addr: Address, tx: Transaction) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      if output.address == addr {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  )
}

fn token_to(addr: Address, tx: Transaction, policy: PolicyId, name: AssetName) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      if output.address == addr {
        total + assets.quantity_of(output.value, policy, name)
      } else {
        total
      }
    },
  )
}

// shortcut: one lending-state transition per script address per transaction; add loan beacons before batching transitions.
fn continuing_output(input: Output, tx: Transaction) -> Output {
  expect [output] = list.filter(tx.outputs, fn(o) { o.address == input.address })
  output
}

fn trusted_price(
  tx: Transaction,
  publisher: VerificationKeyHash,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> Int {
  expect list.has(tx.extra_signatories, publisher)
  expect Some(reference) = list.find(
    tx.reference_inputs,
    fn(input) {
      when input.output.datum is {
        InlineDatum(_) ->
          assets.quantity_of(input.output.value, settings_policy, settings_token_name) == 0
        _ -> False
      }
    },
  )
  expect InlineDatum(data) = reference.output.datum
  expect PriceDatum { stable_units_per_ada, observed_at } = data
  expect stable_units_per_ada > 0
  expect interval.is_entirely_after(tx.validity_range, observed_at)
  expect interval.is_entirely_before(tx.validity_range, observed_at + max_price_age_ms)
  stable_units_per_ada
}

fn offered_value(principal: Int, stable_policy: PolicyId, stable_name: AssetName) -> assets.Assets {
  assets.from_lovelace(state_reserve)
    |> assets.add(stable_policy, stable_name, principal)
}

fn active_value(collateral: Int) -> assets.Assets {
  assets.from_lovelace(collateral + state_reserve)
}

validator lending(
  stable_policy: PolicyId,
  stable_name: AssetName,
  oracle_publisher: VerificationKeyHash,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  spend(
    datum: Option<LoanDatum>,
    action: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(current) = datum
    expect Some(input) = list.find(
      tx.inputs,
      fn(input) { input.output_reference == own_ref },
    )
    when (current, action) is {
      (Offer { lender, principal, repayment, due_at }, CancelOffer) -> {
        expect is_key_address(lender)
        expect principal > 0 && repayment >= principal && due_at > 0
        expect input.output.value == offered_value(principal, stable_policy, stable_name)
        and {
          signed_by(lender, tx.extra_signatories),
          token_to(lender, tx, stable_policy, stable_name) >= principal,
          lovelace_to(lender, tx) >= state_reserve,
          list.filter(tx.outputs, fn(o) { o.address == input.output.address }) == [],
        }
      }
      (Offer { lender, principal, repayment, due_at }, Open(borrower)) -> {
        expect is_key_address(lender)
        expect principal > 0 && repayment >= principal && due_at > 0
        expect is_key_address(borrower)
        expect borrower != lender
        expect signed_by(borrower, tx.extra_signatories)
        expect input.output.value == offered_value(principal, stable_policy, stable_name)
        let settings = protocol_settings.read(tx, settings_policy, settings_token_name)
        expect !settings.pause_protocol
        let price = trusted_price(tx, oracle_publisher, settings_policy, settings_token_name)
        let loan_output = continuing_output(input.output, tx)
        expect InlineDatum(next) = loan_output.datum
        expect Active { lender: next_lender, borrower: next_borrower, debt, collateral, due_at: next_due } = next
        and {
          next_lender == lender,
          next_borrower == borrower,
          debt == repayment,
          next_due == due_at,
          collateral > 0,
          loan_output.value == active_value(collateral),
          token_to(borrower, tx, stable_policy, stable_name) >= principal,
          loan_math.ltv_at_most(repayment, collateral, price, loan_math.max_open_ltv_bps),
        }
      }
      (Active { lender, borrower, debt, collateral, due_at }, Repay(amount)) -> {
        expect debt > 0 && collateral > 0
        expect amount > 0 && amount <= debt
        expect signed_by(borrower, tx.extra_signatories)
        expect token_to(lender, tx, stable_policy, stable_name) >= amount
        if amount == debt {
          and {
            lovelace_to(borrower, tx) >= collateral,
            lovelace_to(lender, tx) >= state_reserve,
            list.filter(tx.outputs, fn(o) { o.address == input.output.address }) == [],
          }
        } else {
          let output = continuing_output(input.output, tx)
          expect InlineDatum(next) = output.datum
          expect next == Active { lender, borrower, debt: debt - amount, collateral, due_at }
          output.value == active_value(collateral)
        }
      }
      (Active { lender, borrower, debt, collateral, due_at }, Liquidate(liquidator)) -> {
        expect is_key_address(liquidator)
        expect liquidator != lender && liquidator != borrower
        expect signed_by(liquidator, tx.extra_signatories)
        let price = trusted_price(tx, oracle_publisher, settings_policy, settings_token_name)
        let overdue = interval.is_entirely_after(tx.validity_range, due_at + grace_ms)
        let full = overdue || loan_math.ltv_reached(debt, collateral, price, loan_math.full_ltv_bps)
        expect full || loan_math.ltv_reached(debt, collateral, price, loan_math.partial_ltv_bps)
        if full {
          let max_payment = loan_math.max_payment_for_collateral(collateral, price)
          let paid = if debt < max_payment { debt } else { max_payment }
          expect paid > 0
          let ada_reward = if paid == debt {
            loan_math.ada_for_payment(paid, price)
          } else {
            collateral
          }
          and {
            token_to(lender, tx, stable_policy, stable_name) >= paid,
            lovelace_to(liquidator, tx) >= ada_reward,
            lovelace_to(borrower, tx) >= collateral - ada_reward,
            lovelace_to(lender, tx) >= state_reserve,
            list.filter(tx.outputs, fn(o) { o.address == input.output.address }) == [],
          }
        } else {
          let paid = loan_math.partial_payment(debt, collateral, price)
          let ada_reward = loan_math.ada_for_payment(paid, price)
          expect paid > 0 && paid < debt && ada_reward <= collateral
          let output = continuing_output(input.output, tx)
          expect InlineDatum(next) = output.datum
          expect next == Active {
            lender,
            borrower,
            debt: debt - paid,
            collateral: collateral - ada_reward,
            due_at,
          }
          and {
            token_to(lender, tx, stable_policy, stable_name) >= paid,
            lovelace_to(liquidator, tx) >= ada_reward,
            output.value == active_value(collateral - ada_reward),
          }
        }
      }
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

const stable_policy_test = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const stable_name_test = "USDTEST"
const lender_test = #"11111111111111111111111111111111111111111111111111111111"
const borrower_test = #"22222222222222222222222222222222222222222222222222222222"
const liquidator_test = #"33333333333333333333333333333333333333333333333333333333"
const oracle_test = #"44444444444444444444444444444444444444444444444444444444"
const loan_script_test = #"55555555555555555555555555555555555555555555555555555555"

fn test_ref(index: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"6666666666666666666666666666666666666666666666666666666666666666",
    output_index: index,
  }
}

fn test_offer() -> LoanDatum {
  Offer {
    lender: address.from_verification_key(lender_test),
    principal: 500_000_000,
    repayment: 525_000_000,
    due_at: 2_000_000,
  }
}

fn test_price(observed_at: Int) -> Input {
  Input {
    output_reference: test_ref(9),
    output: Output {
      address: address.from_verification_key(oracle_test),
      value: assets.from_lovelace(state_reserve),
      datum: InlineDatum(PriceDatum {
        stable_units_per_ada: 1_000_000,
        observed_at,
      }),
      reference_script: None,
    },
  }
}

fn test_offer_input(offer: LoanDatum) -> Input {
  when offer is {
    Offer { principal, .. } -> Input {
      output_reference: test_ref(0),
      output: Output {
        address: address.from_script(loan_script_test),
        value: offered_value(principal, stable_policy_test, stable_name_test),
        datum: InlineDatum(offer),
        reference_script: None,
      },
    }
    _ -> fail
  }
}

fn test_open_tx(collateral: Int, paused: Bool) -> Transaction {
  let offer = test_offer()
  let borrower = address.from_verification_key(borrower_test)
  let active = Active {
    lender: address.from_verification_key(lender_test),
    borrower,
    debt: 525_000_000,
    collateral,
    due_at: 2_000_000,
  }
  Transaction {
    ..placeholder,
    inputs: [test_offer_input(offer)],
    reference_inputs: [mock_settings_input(paused), test_price(1_000_000)],
    outputs: [
      Output {
        address: address.from_script(loan_script_test),
        value: active_value(collateral),
        datum: InlineDatum(active),
        reference_script: None,
      },
      Output {
        address: borrower,
        value: assets.from_asset(stable_policy_test, stable_name_test, 500_000_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    extra_signatories: [lender_test, borrower_test, oracle_test],
    validity_range: interval.between(1_000_001, 1_000_100),
  }
}

test borrower_opens_funded_offer_below_40_percent_total_debt_ltv() {
  let borrower = address.from_verification_key(borrower_test)
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    test_open_tx(1_400_000_000, False),
  )
}

test borrower_opens_without_lender_signature() {
  let borrower = address.from_verification_key(borrower_test)
  let tx = Transaction {
    ..test_open_tx(1_400_000_000, False),
    extra_signatories: [borrower_test, oracle_test],
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    tx,
  )
}

test reject_opening_without_borrower_signature() fail {
  let borrower = address.from_verification_key(borrower_test)
  let tx = Transaction {
    ..test_open_tx(1_400_000_000, False),
    extra_signatories: [lender_test, oracle_test],
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    tx,
  )
}

test reject_opening_when_settings_pause_is_active() fail {
  let borrower = address.from_verification_key(borrower_test)
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    test_open_tx(1_400_000_000, True),
  )
}

test reject_opening_without_settings_reference() fail {
  let borrower = address.from_verification_key(borrower_test)
  let tx = Transaction {
    ..test_open_tx(1_400_000_000, False),
    reference_inputs: [test_price(1_000_000)],
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    tx,
  )
}

test reject_opening_above_40_percent_total_debt_ltv() fail {
  let borrower = address.from_verification_key(borrower_test)
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    test_open_tx(1_300_000_000, False),
  )
}

test borrower_can_fully_repay_without_price_reference() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let active = Active {
    lender,
    borrower,
    debt: 525_000_000,
    collateral: 1_000_000_000,
    due_at: 2_000_000,
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(1),
      output: Output {
        address: address.from_script(loan_script_test),
        value: active_value(1_000_000_000),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    outputs: [
      Output {
        address: borrower,
        value: assets.from_lovelace(1_000_000_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve)
          |> assets.add(stable_policy_test, stable_name_test, 525_000_000),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    extra_signatories: [borrower_test],
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(active),
    Repay(525_000_000),
    test_ref(1),
    tx,
  )
}

test reject_liquidation_below_60_percent_ltv() fail {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let active = Active { lender, borrower, debt: 599_999_999, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(2),
      output: Output {
        address: address.from_script(loan_script_test),
        value: active_value(1_000_000_000),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    reference_inputs: [test_price(1_000_000)],
    extra_signatories: [liquidator_test, oracle_test],
    validity_range: interval.between(1_000_001, 1_000_100),
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(active),
    Liquidate(liquidator),
    test_ref(2),
    tx,
  )
}

test liquidator_can_partially_liquidate_at_60_percent() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let debt = 700_000_000
  let collateral = 1_000_000_000
  let paid = loan_math.partial_payment(debt, collateral, 1_000_000)
  let ada_reward = loan_math.ada_for_payment(paid, 1_000_000)
  let active = Active { lender, borrower, debt, collateral, due_at: 2_000_000 }
  let next = Active {
    lender,
    borrower,
    debt: debt - paid,
    collateral: collateral - ada_reward,
    due_at: 2_000_000,
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(3),
      output: Output {
        address: address.from_script(loan_script_test),
        value: active_value(collateral),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    reference_inputs: [test_price(1_000_000)],
    outputs: [
      Output {
        address: address.from_script(loan_script_test),
        value: active_value(collateral - ada_reward),
        datum: InlineDatum(next),
        reference_script: None,
      },
      Output {
        address: lender,
        value: assets.from_asset(stable_policy_test, stable_name_test, paid),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: liquidator,
        value: assets.from_lovelace(ada_reward),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    extra_signatories: [liquidator_test, oracle_test],
    validity_range: interval.between(1_000_001, 1_000_100),
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(active),
    Liquidate(liquidator),
    test_ref(3),
    tx,
  )
}

test liquidator_can_fully_liquidate_at_75_percent() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let debt = 750_000_000
  let collateral = 1_000_000_000
  let ada_reward = loan_math.ada_for_payment(debt, 1_000_000)
  let active = Active { lender, borrower, debt, collateral, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(4),
      output: Output {
        address: address.from_script(loan_script_test),
        value: active_value(collateral),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    reference_inputs: [test_price(1_000_000)],
    outputs: [
      Output {
        address: borrower,
        value: assets.from_lovelace(collateral - ada_reward),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve)
          |> assets.add(stable_policy_test, stable_name_test, debt),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: liquidator,
        value: assets.from_lovelace(ada_reward),
        datum: transaction.NoDatum,
        reference_script: None,
      },
    ],
    extra_signatories: [liquidator_test, oracle_test],
    validity_range: interval.between(1_000_001, 1_000_100),
  }
  lending.spend(
    stable_policy_test,
    stable_name_test,
    oracle_test,
    test_settings_policy,
    test_settings_token_name,
    Some(active),
    Liquidate(liquidator),
    test_ref(4),
    tx,
  )
}

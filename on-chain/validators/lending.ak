use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval
use cardano/address.{Address, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{InlineDatum, Input, Output, OutputReference, Transaction, placeholder}
use helpers.{mock_settings_input, test_settings_policy, test_settings_token_name}
use loan_math
use loan_rewards
use protocol_settings

const grace_ms = 86_400_000
const max_price_age_ms = 300_000
const state_reserve = 2_000_000
const protocol_fee_bps = 500

fn protocol_fee(amount: Int) -> Int {
  amount * protocol_fee_bps / 10_000
}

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
    loan_id: ByteArray,
    reward_policy: PolicyId,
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

fn tokens_to_key(tx: Transaction, key: VerificationKeyHash, policy: PolicyId, name: AssetName) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      when output.address.payment_credential is {
        VerificationKey(hash) ->
          if hash == key {
            total + assets.quantity_of(output.value, policy, name)
          } else {
            total
          }
        _ -> total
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

fn active_value(collateral: Int, policy: PolicyId, loan_id: AssetName) -> assets.Assets {
  assets.from_lovelace(collateral + state_reserve)
    |> assets.add(policy, loan_id, 1)
}

validator lending(
  stable_policy: PolicyId,
  stable_name: AssetName,
  oracle_publisher: VerificationKeyHash,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  protocol_treasury: VerificationKeyHash,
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
        expect Active { lender: next_lender, borrower: next_borrower, loan_id: next_loan_id, reward_policy, debt, collateral, due_at: next_due } = next
        let loan_id = loan_rewards.loan_id(own_ref)
        and {
          next_lender == lender,
          next_borrower == borrower,
          next_loan_id == loan_id,
          debt == repayment,
          next_due == due_at,
          collateral > 0,
          assets.quantity_of(tx.mint, reward_policy, loan_id) == 1,
          loan_output.value == active_value(collateral, reward_policy, loan_id),
          token_to(borrower, tx, stable_policy, stable_name) >= principal,
          loan_math.ltv_at_most(repayment, collateral, price, loan_math.max_open_ltv_bps),
        }
      }
      (Active { lender, borrower, loan_id, reward_policy, debt, collateral, due_at }, Repay(amount)) -> {
        expect input.output.value == active_value(collateral, reward_policy, loan_id)
        expect debt > 0 && collateral > 0
        expect amount > 0 && amount <= debt
        expect signed_by(borrower, tx.extra_signatories)
        expect token_to(lender, tx, stable_policy, stable_name) >= amount
        expect tokens_to_key(tx, protocol_treasury, stable_policy, stable_name) >= protocol_fee(amount)
        if amount == debt {
          expect list.filter(tx.outputs, fn(o) { o.address == input.output.address }) == []
          let borrower_reward = loan_rewards.reward_name(loan_id, #"00")
          let lender_reward = loan_rewards.reward_name(loan_id, #"01")
          and {
            lovelace_to(borrower, tx) >= collateral,
            lovelace_to(lender, tx) >= state_reserve,
            assets.quantity_of(tx.mint, reward_policy, loan_id) == -1,
            assets.quantity_of(tx.mint, reward_policy, borrower_reward) == 1,
            assets.quantity_of(tx.mint, reward_policy, lender_reward) == 1,
            token_to(borrower, tx, reward_policy, borrower_reward) == 1,
            token_to(lender, tx, reward_policy, lender_reward) == 1,
          }
        } else {
          expect [] = tx.mint |> assets.tokens(reward_policy) |> dict.to_pairs()
          let output = continuing_output(input.output, tx)
          expect InlineDatum(next) = output.datum
          expect next == Active { lender, borrower, loan_id, reward_policy, debt: debt - amount, collateral, due_at }
          output.value == active_value(collateral, reward_policy, loan_id)
        }
      }
      (Active { lender, borrower, loan_id, reward_policy, debt, collateral, due_at }, Liquidate(liquidator)) -> {
        expect input.output.value == active_value(collateral, reward_policy, loan_id)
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
          let payments_valid = and {
            token_to(lender, tx, stable_policy, stable_name) >= paid,
            lovelace_to(liquidator, tx) >= ada_reward,
            lovelace_to(borrower, tx) >= collateral - ada_reward,
            lovelace_to(lender, tx) >= state_reserve,
            assets.quantity_of(tx.mint, reward_policy, loan_id) == -1,
          }
          expect list.filter(tx.outputs, fn(o) { o.address == input.output.address }) == []
          if paid == debt {
            let lender_reward = loan_rewards.reward_name(loan_id, #"01")
            and {
              payments_valid,
              assets.quantity_of(tx.mint, reward_policy, lender_reward) == 1,
              token_to(lender, tx, reward_policy, lender_reward) == 1,
            }
          } else {
            and {
              payments_valid,
              assets.quantity_of(tx.mint, reward_policy, loan_rewards.reward_name(loan_id, #"00")) == 0,
              assets.quantity_of(tx.mint, reward_policy, loan_rewards.reward_name(loan_id, #"01")) == 0,
            }
          }
        } else {
          let paid = loan_math.partial_payment(debt, collateral, price)
          let ada_reward = loan_math.ada_for_payment(paid, price)
          expect paid > 0 && paid < debt && ada_reward <= collateral
          expect [] = tx.mint |> assets.tokens(reward_policy) |> dict.to_pairs()
          let output = continuing_output(input.output, tx)
          expect InlineDatum(next) = output.datum
          expect next == Active {
            lender,
            borrower,
            loan_id,
            reward_policy,
            debt: debt - paid,
            collateral: collateral - ada_reward,
            due_at,
          }
          and {
            token_to(lender, tx, stable_policy, stable_name) >= paid,
            lovelace_to(liquidator, tx) >= ada_reward,
            output.value == active_value(collateral - ada_reward, reward_policy, loan_id),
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
const treasury_test = #"88888888888888888888888888888888888888888888888888888888"
const loan_script_test = #"55555555555555555555555555555555555555555555555555555555"
const reward_policy_test = #"77777777777777777777777777777777777777777777777777777777"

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

fn test_loan_id(index: Int) -> ByteArray {
  loan_rewards.loan_id(test_ref(index))
}

fn test_active_value(collateral: Int, loan_id: ByteArray) -> assets.Assets {
  active_value(collateral, reward_policy_test, loan_id)
}

fn test_open_tx(collateral: Int, paused: Bool) -> Transaction {
  let offer = test_offer()
  let borrower = address.from_verification_key(borrower_test)
  let loan_id = test_loan_id(0)
  let active = Active {
    lender: address.from_verification_key(lender_test),
    borrower,
    loan_id,
    reward_policy: reward_policy_test,
    debt: 525_000_000,
    collateral,
    due_at: 2_000_000,
  }
  Transaction {
    ..placeholder,
    inputs: [test_offer_input(offer)],
    mint: assets.from_asset(reward_policy_test, loan_id, 1),
    reference_inputs: [mock_settings_input(paused), test_price(1_000_000)],
    outputs: [
      Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(collateral, loan_id),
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
    treasury_test,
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
    treasury_test,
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
    treasury_test,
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
    treasury_test,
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
    treasury_test,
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
    treasury_test,
    Some(test_offer()),
    Open(borrower),
    test_ref(0),
    test_open_tx(1_300_000_000, False),
  )
}

test borrower_can_fully_repay_without_price_reference() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let loan_id = test_loan_id(10)
  let borrower_reward = loan_rewards.reward_name(loan_id, #"00")
  let lender_reward = loan_rewards.reward_name(loan_id, #"01")
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt: 525_000_000, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(1),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(1_000_000_000, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    mint: assets.from_asset(reward_policy_test, loan_id, -1)
      |> assets.add(reward_policy_test, borrower_reward, 1)
      |> assets.add(reward_policy_test, lender_reward, 1),
    outputs: [
      Output {
        address: borrower,
        value: assets.from_lovelace(1_000_000_000)
          |> assets.add(reward_policy_test, borrower_reward, 1),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve)
          |> assets.add(stable_policy_test, stable_name_test, 525_000_000)
          |> assets.add(reward_policy_test, lender_reward, 1),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: address.from_verification_key(treasury_test),
        value: assets.from_asset(stable_policy_test, stable_name_test, protocol_fee(525_000_000)),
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
    treasury_test,
    Some(active),
    Repay(525_000_000),
    test_ref(1),
    tx,
  )
}

test reject_repayment_without_protocol_fee() fail {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let loan_id = test_loan_id(17)
  let borrower_reward = loan_rewards.reward_name(loan_id, #"00")
  let lender_reward = loan_rewards.reward_name(loan_id, #"01")
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt: 525_000_000, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(17),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(1_000_000_000, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    mint: assets.from_asset(reward_policy_test, loan_id, -1)
      |> assets.add(reward_policy_test, borrower_reward, 1)
      |> assets.add(reward_policy_test, lender_reward, 1),
    outputs: [
      Output {
        address: borrower,
        value: assets.from_lovelace(1_000_000_000)
          |> assets.add(reward_policy_test, borrower_reward, 1),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve)
          |> assets.add(stable_policy_test, stable_name_test, 525_000_000)
          |> assets.add(reward_policy_test, lender_reward, 1),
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
    treasury_test,
    Some(active),
    Repay(525_000_000),
    test_ref(17),
    tx,
  )
}

test reject_forged_active_datum_without_loan_marker() fail {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let loan_id = test_loan_id(15)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt: 525_000_000, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(15),
      output: Output {
        address: address.from_script(loan_script_test),
        value: assets.from_lovelace(1_002_000_000),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    outputs: [
      Output { address: borrower, value: assets.from_lovelace(1_000_000_000), datum: transaction.NoDatum, reference_script: None },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve) |> assets.add(stable_policy_test, stable_name_test, 525_000_000),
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
    treasury_test,
    Some(active),
    Repay(525_000_000),
    test_ref(15),
    tx,
  )
}

test reject_full_repayment_without_reward_mints() fail {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let loan_id = test_loan_id(11)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt: 525_000_000, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(5),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(1_000_000_000, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    mint: assets.from_asset(reward_policy_test, loan_id, -1),
    outputs: [
      Output { address: borrower, value: assets.from_lovelace(1_000_000_000), datum: transaction.NoDatum, reference_script: None },
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve) |> assets.add(stable_policy_test, stable_name_test, 525_000_000),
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
    treasury_test,
    Some(active),
    Repay(525_000_000),
    test_ref(5),
    tx,
  )
}

test reject_liquidation_below_60_percent_ltv() fail {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let loan_id = test_loan_id(12)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt: 599_999_999, collateral: 1_000_000_000, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(2),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(1_000_000_000, loan_id),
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
    treasury_test,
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
  let loan_id = test_loan_id(13)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt, collateral, due_at: 2_000_000 }
  let next = Active {
    lender,
    borrower,
    loan_id,
    reward_policy: reward_policy_test,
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
        value: test_active_value(collateral, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    reference_inputs: [test_price(1_000_000)],
    outputs: [
      Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(collateral - ada_reward, loan_id),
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
    treasury_test,
    Some(active),
    Liquidate(liquidator),
    test_ref(3),
    tx,
  )
}

test full_liquidation_with_shortfall_does_not_mint_lender_reward() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let debt = 1_000_000_000
  let collateral = 1_000_000_000
  let loan_id = test_loan_id(16)
  let paid = loan_math.max_payment_for_collateral(collateral, 1_000_000)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt, collateral, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(16),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(collateral, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    mint: assets.from_asset(reward_policy_test, loan_id, -1),
    reference_inputs: [test_price(1_000_000)],
    outputs: [
      Output {
        address: lender,
        value: assets.from_lovelace(state_reserve) |> assets.add(stable_policy_test, stable_name_test, paid),
        datum: transaction.NoDatum,
        reference_script: None,
      },
      Output { address: liquidator, value: assets.from_lovelace(collateral), datum: transaction.NoDatum, reference_script: None },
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
    treasury_test,
    Some(active),
    Liquidate(liquidator),
    test_ref(16),
    tx,
  )
}

test liquidator_can_fully_liquidate_at_75_percent() {
  let borrower = address.from_verification_key(borrower_test)
  let lender = address.from_verification_key(lender_test)
  let liquidator = address.from_verification_key(liquidator_test)
  let debt = 750_000_000
  let collateral = 1_000_000_000
  let loan_id = test_loan_id(14)
  let lender_reward = loan_rewards.reward_name(loan_id, #"01")
  let ada_reward = loan_math.ada_for_payment(debt, 1_000_000)
  let active = Active { lender, borrower, loan_id, reward_policy: reward_policy_test, debt, collateral, due_at: 2_000_000 }
  let tx = Transaction {
    ..placeholder,
    inputs: [Input {
      output_reference: test_ref(4),
      output: Output {
        address: address.from_script(loan_script_test),
        value: test_active_value(collateral, loan_id),
        datum: InlineDatum(active),
        reference_script: None,
      },
    }],
    mint: assets.from_asset(reward_policy_test, loan_id, -1)
      |> assets.add(reward_policy_test, lender_reward, 1),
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
          |> assets.add(stable_policy_test, stable_name_test, debt)
          |> assets.add(reward_policy_test, lender_reward, 1),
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
    treasury_test,
    Some(active),
    Liquidate(liquidator),
    test_ref(4),
    tx,
  )
}

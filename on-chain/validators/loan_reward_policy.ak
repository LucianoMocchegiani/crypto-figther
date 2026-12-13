use aiken/collection/dict
use aiken/collection/list
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use lending.{Active, Offer}
use loan_rewards

pub type MintAction {
  IssueLoan(ByteArray)
  CloseLoan(ByteArray, Bool, Bool)
  ConsumeTicket(ByteArray, ByteArray, Address)
}

fn signed_by(address: Address, signatories: List<ByteArray>) -> Bool {
  when address.payment_credential is {
    VerificationKey(key_hash) -> list.has(signatories, key_hash)
    _ -> False
  }
}

fn ticket_input_quantity(
  tx: Transaction,
  owner: Address,
  policy_id: PolicyId,
  ticket: AssetName,
) -> Int {
  list.foldl(
    tx.inputs,
    0,
    fn(input, total) {
      if input.output.address == owner {
        total + assets.quantity_of(input.output.value, policy_id, ticket)
      } else {
        total
      }
    },
  )
}

validator loan_reward_policy(lending_script_hash: ByteArray) {
  mint(action: MintAction, policy_id: PolicyId, tx: Transaction) {
    let minted = tx.mint |> assets.tokens(policy_id) |> dict.to_pairs()
    when action is {
      IssueLoan(loan_id) -> {
        expect [Pair(asset_name, amount)] = minted
        expect [offer] = list.filter(
          tx.inputs,
          fn(input) {
            input.output.address.payment_credential == Script(
              lending_script_hash,
            )
          },
        )
        expect InlineDatum(offer_data) = offer.output.datum
        expect Offer { .. } = offer_data
        let expected_loan_id = loan_rewards.loan_id(offer.output_reference)
        expect [active] = list.filter(
          tx.outputs,
          fn(output) { output.address == offer.output.address },
        )
        expect InlineDatum(active_data) = active.datum
        expect Active { loan_id: output_id, reward_policy, .. } = active_data
        and {
          loan_id == expected_loan_id,
          asset_name == loan_id,
          output_id == loan_id,
          reward_policy == policy_id,
          amount == 1,
          assets.quantity_of(active.value, policy_id, loan_id) == 1,
        }
      }
      CloseLoan(loan_id, borrower_reward, lender_reward) -> {
        expect [active] = list.filter(
          tx.inputs,
          fn(input) {
            input.output.address.payment_credential == Script(
              lending_script_hash,
            )
          },
        )
        expect InlineDatum(active_data) = active.output.datum
        expect Active { loan_id: input_id, reward_policy, .. } = active_data
        expect input_id == loan_id && reward_policy == policy_id
        expect assets.quantity_of(active.output.value, policy_id, loan_id) == 1
        let borrower_name = loan_rewards.reward_name(loan_id, #"00")
        let lender_name = loan_rewards.reward_name(loan_id, #"01")
        if borrower_reward && lender_reward {
          expect [_, _, _] = minted
          and {
            assets.quantity_of(tx.mint, policy_id, loan_id) == -1,
            assets.quantity_of(tx.mint, policy_id, borrower_name) == 1,
            assets.quantity_of(tx.mint, policy_id, lender_name) == 1,
          }
        } else if !borrower_reward && lender_reward {
          expect [_, _] = minted
          and {
            assets.quantity_of(tx.mint, policy_id, loan_id) == -1,
            assets.quantity_of(tx.mint, policy_id, borrower_name) == 0,
            assets.quantity_of(tx.mint, policy_id, lender_name) == 1,
          }
        } else {
          expect [Pair(asset_name, amount)] = minted
          and {
            !borrower_reward && !lender_reward,
            asset_name == loan_id,
            amount == -1,
          }
        }
      }
      ConsumeTicket(loan_id, role, beneficiary) -> {
        let ticket = loan_rewards.reward_name(loan_id, role)
        expect [Pair(asset_name, amount)] = minted
        and {
          role == #"00" || role == #"01",
          asset_name == ticket,
          amount == -1,
          ticket_input_quantity(tx, beneficiary, policy_id, ticket) == 1,
          signed_by(beneficiary, tx.extra_signatories),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

const test_lending_hash =
  #"55555555555555555555555555555555555555555555555555555555"

const test_policy = #"77777777777777777777777777777777777777777777777777777777"

const test_lender = #"11111111111111111111111111111111111111111111111111111111"

const test_borrower =
  #"22222222222222222222222222222222222222222222222222222222"

fn test_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"6666666666666666666666666666666666666666666666666666666666666666",
    output_index: 7,
  }
}

fn test_open_tx(loan_id: ByteArray) -> Transaction {
  let offer = Offer {
    lender: address.from_verification_key(test_lender),
    principal: 500_000_000,
    repayment: 525_000_000,
    due_at: 2_000_000,
  }
  let active = Active {
    lender: address.from_verification_key(test_lender),
    borrower: address.from_verification_key(test_borrower),
    loan_id,
    reward_policy: test_policy,
    debt: 525_000_000,
    collateral: 1_400_000_000,
    due_at: 2_000_000,
  }
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: address.from_script(test_lending_hash),
          value: assets.from_lovelace(2_000_000),
          datum: InlineDatum(offer),
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(test_policy, loan_id, 1),
    outputs: [
      Output {
        address: address.from_script(test_lending_hash),
        value: assets.from_lovelace(1_402_000_000)
          |> assets.add(test_policy, loan_id, 1),
        datum: InlineDatum(active),
        reference_script: None,
      },
    ],
  }
}

test issue_marker_is_bound_to_offer_reference() {
  let loan_id = loan_rewards.loan_id(test_ref())
  loan_reward_policy.mint(
    test_lending_hash,
    IssueLoan(loan_id),
    test_policy,
    test_open_tx(loan_id),
  )
}

test reject_issue_with_caller_chosen_loan_id() fail {
  let loan_id = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  loan_reward_policy.mint(
    test_lending_hash,
    IssueLoan(loan_id),
    test_policy,
    test_open_tx(loan_id),
  )
}

test close_mints_exactly_the_two_eligible_tickets() {
  let loan_id = loan_rewards.loan_id(test_ref())
  let active = Active {
    lender: address.from_verification_key(test_lender),
    borrower: address.from_verification_key(test_borrower),
    loan_id,
    reward_policy: test_policy,
    debt: 525_000_000,
    collateral: 1_400_000_000,
    due_at: 2_000_000,
  }
  let tx = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: address.from_script(test_lending_hash),
          value: assets.from_lovelace(1_402_000_000)
            |> assets.add(test_policy, loan_id, 1),
          datum: InlineDatum(active),
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(test_policy, loan_id, -1)
      |> assets.add(test_policy, loan_rewards.reward_name(loan_id, #"00"), 1)
      |> assets.add(test_policy, loan_rewards.reward_name(loan_id, #"01"), 1),
  }
  loan_reward_policy.mint(
    test_lending_hash,
    CloseLoan(loan_id, True, True),
    test_policy,
    tx,
  )
}

test consume_ticket_requires_its_beneficiary_signature() {
  let loan_id = loan_rewards.loan_id(test_ref())
  let beneficiary = address.from_verification_key(test_borrower)
  let ticket = loan_rewards.reward_name(loan_id, #"00")
  let tx = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: beneficiary,
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_policy, ticket, 1),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(test_policy, ticket, -1),
    extra_signatories: [test_borrower],
  }
  loan_reward_policy.mint(
    test_lending_hash,
    ConsumeTicket(loan_id, #"00", beneficiary),
    test_policy,
    tx,
  )
}

test rejects_ticket_consumption_without_beneficiary_signature() fail {
  let loan_id = loan_rewards.loan_id(test_ref())
  let beneficiary = address.from_verification_key(test_borrower)
  let ticket = loan_rewards.reward_name(loan_id, #"00")
  let tx = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: beneficiary,
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_policy, ticket, 1),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(test_policy, ticket, -1),
  }
  loan_reward_policy.mint(
    test_lending_hash,
    ConsumeTicket(loan_id, #"00", beneficiary),
    test_policy,
    tx,
  )
}

test rejects_consuming_the_loan_marker_as_a_reward_ticket() fail {
  let loan_id = loan_rewards.loan_id(test_ref())
  let beneficiary = address.from_verification_key(test_borrower)
  let tx = Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: beneficiary,
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_policy, loan_id, 1),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    mint: assets.from_asset(test_policy, loan_id, -1),
    extra_signatories: [test_borrower],
  }
  loan_reward_policy.mint(
    test_lending_hash,
    ConsumeTicket(loan_id, #"00", beneficiary),
    test_policy,
    tx,
  )
}

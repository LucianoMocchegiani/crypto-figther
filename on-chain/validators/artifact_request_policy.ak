use aiken/collection/dict
use aiken/collection/list
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{Address, Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use artifact_oracle
use artifact_randomness
use artifact_request_types

pub type Action {
  Create(ByteArray, Address, Int, Int)
  Finalize(ByteArray, Int, Int, ByteArray, ByteArray)
  Cancel(ByteArray)
}

validator artifact_request_policy(
  reward_policy: PolicyId,
  request_script_hash: ByteArray,
  oracle_key: ByteArray,
  network_id: Int,
) {
  mint(action: Action, policy_id: PolicyId, tx: Transaction) {
    let minted = tx.mint |> assets.tokens(policy_id) |> dict.to_pairs()
    when action is {
      Create(request_id, beneficiary, target_slot, target_time) -> {
        let marker = artifact_request_types.marker_name(request_id)
        let deadline = target_time + 1_800_000
        expect [Pair(asset_name, amount)] = minted
        expect [request_output] = list.filter(
          tx.outputs,
          fn(output) {
            output.address.payment_credential == Script(request_script_hash)
          },
        )
        expect InlineDatum(datum) = request_output.datum
        and {
          bytearray.length(request_id) == 32,
          bytearray.length(oracle_key) == 32,
          network_id >= 0 && network_id <= 15,
          target_slot >= 0,
          target_time > 600_000,
          // shortcut: trusts the oracle to confirm target_slot is future at target_time; replace with on-chain era-aware slot/time conversion.
          interval.is_entirely_before(tx.validity_range, target_time - 600_000),
          artifact_request_types.signed_by(beneficiary, tx.extra_signatories),
          assets.quantity_of(tx.mint, reward_policy, request_id) == -1,
          artifact_request_types.ticket_input_quantity(
            tx.inputs,
            beneficiary,
            reward_policy,
            request_id,
          ) == 1,
          asset_name == marker,
          amount == 1,
          assets.quantity_of(request_output.value, policy_id, marker) == 1,
          datum == artifact_request_types.Request {
            request_id,
            beneficiary,
            reward_policy,
            request_policy: policy_id,
            oracle_key,
            network_id,
            target_slot,
            target_time,
            report_deadline: deadline,
          },
        }
      }
      Finalize(request_id, block_slot, block_height, block_hash, signature) -> {
        expect [Pair(_, _), Pair(_, _)] = minted
        expect Some(request_input) = artifact_request_types.request_input(
          tx,
          request_script_hash,
        )
        expect InlineDatum(datum) = request_input.output.datum
        expect  
            artifact_request_types.Request {
              request_id: stored_id,
              beneficiary,
              reward_policy: stored_reward_policy,
              request_policy: stored_policy,
              oracle_key: stored_oracle_key,
              network_id: stored_network_id,
              target_slot,
              report_deadline,
              ..
            }
          = datum
        let marker = artifact_request_types.marker_name(request_id)
        let seed = artifact_randomness.derive_seed(request_id, block_hash)
        and {
          stored_id == request_id,
          stored_reward_policy == reward_policy,
          stored_policy == policy_id,
          stored_oracle_key == oracle_key,
          stored_network_id == network_id,
          assets.quantity_of(request_input.output.value, policy_id, marker) == 1,
          assets.quantity_of(tx.mint, policy_id, marker) == -1,
          assets.quantity_of(tx.mint, policy_id, seed) == 1,
          artifact_request_types.quantity_at_address(
            tx,
            beneficiary,
            policy_id,
            seed,
          ) == 1,
          artifact_request_types.lovelace_at_address(tx, beneficiary) >= assets.lovelace_of(
            request_input.output.value,
          ),
          artifact_request_types.signed_by(beneficiary, tx.extra_signatories),
          interval.is_entirely_before(tx.validity_range, report_deadline),
          artifact_oracle.verify_report(
            oracle_key,
            signature,
            network_id,
            request_id,
            target_slot,
            block_slot,
            block_height,
            block_hash,
          ),
        }
      }
      Cancel(request_id) -> {
        expect [Pair(marker, amount)] = minted
        expect Some(request_input) = artifact_request_types.request_input(
          tx,
          request_script_hash,
        )
        expect InlineDatum(datum) = request_input.output.datum
        expect  
            artifact_request_types.Request {
              request_id: stored_id,
              beneficiary,
              reward_policy: stored_reward_policy,
              request_policy: stored_policy,
              report_deadline,
              ..
            }
          = datum
        let request_marker = artifact_request_types.marker_name(request_id)
        and {
          stored_id == request_id,
          stored_reward_policy == reward_policy,
          stored_policy == policy_id,
          marker == request_marker,
          amount == -1,
          assets.quantity_of(
            request_input.output.value,
            policy_id,
            request_marker,
          ) == 1,
          assets.quantity_of(tx.mint, policy_id, request_id) == 0,
          artifact_request_types.lovelace_at_address(tx, beneficiary) >= assets.lovelace_of(
            request_input.output.value,
          ),
          interval.is_entirely_after(tx.validity_range, report_deadline),
        }
      }
    }
  }

  else(_) {
    fail
  }
}

const test_reward_policy =
  #"11111111111111111111111111111111111111111111111111111111"

const test_request_script =
  #"22222222222222222222222222222222222222222222222222222222"

const test_policy = #"33333333333333333333333333333333333333333333333333333333"

const test_oracle_key =
  #"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"

const test_signature =
  #"0001003f12c6381a7749c73abe618ab732f545460589df085b2b8e0d2986efde5faea2aa296c03b119727cbb1591ee9b865c63dcde278445205f9a191aa74604"

const test_id =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const test_hash =
  #"3333333333333333333333333333333333333333333333333333333333333333"

const test_seed =
  #"98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141"

const test_beneficiary_key =
  #"44444444444444444444444444444444444444444444444444444444"

fn test_beneficiary() -> Address {
  address.from_verification_key(test_beneficiary_key)
}

fn test_request(request_policy: PolicyId) -> artifact_request_types.Datum {
  artifact_request_types.Request {
    request_id: test_id,
    beneficiary: test_beneficiary(),
    reward_policy: test_reward_policy,
    request_policy,
    oracle_key: test_oracle_key,
    network_id: 0,
    target_slot: 1000,
    target_time: 2_000_000,
    report_deadline: 3_800_000,
  }
}

fn test_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"5555555555555555555555555555555555555555555555555555555555555555",
    output_index: 0,
  }
}

fn create_tx(target_time: Int) -> Transaction {
  let marker = artifact_request_types.marker_name(test_id)
  let datum = artifact_request_types.Request {
    request_id: test_id,
    beneficiary: test_beneficiary(),
    reward_policy: test_reward_policy,
    request_policy: test_policy,
    oracle_key: test_oracle_key,
    network_id: 0,
    target_slot: 1000,
    target_time,
    report_deadline: target_time + 1_800_000,
  }
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: test_beneficiary(),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_reward_policy, test_id, 1),
          datum: NoDatum,
          reference_script: None,
        },
      },
    ],
    outputs: [
      Output {
        address: address.from_script(test_request_script),
        value: assets.from_lovelace(2_000_000)
          |> assets.add(test_policy, marker, 1),
        datum: InlineDatum(datum),
        reference_script: None,
      },
    ],
    mint: assets.from_asset(test_policy, marker, 1)
      |> assets.add(test_reward_policy, test_id, -1),
    extra_signatories: [test_beneficiary_key],
    validity_range: interval.between(1_000_001, 1_000_100),
  }
}

fn finalize_tx() -> Transaction {
  let marker = artifact_request_types.marker_name(test_id)
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: address.from_script(test_request_script),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_policy, marker, 1),
          datum: InlineDatum(test_request(test_policy)),
          reference_script: None,
        },
      },
    ],
    outputs: [
      Output {
        address: test_beneficiary(),
        value: assets.from_lovelace(2_000_000)
          |> assets.add(test_policy, test_seed, 1),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    mint: assets.from_asset(test_policy, marker, -1)
      |> assets.add(test_policy, test_seed, 1),
    extra_signatories: [test_beneficiary_key],
    validity_range: interval.between(2_000_001, 2_000_100),
  }
}

test request_creation_consumes_the_official_reward_ticket_and_fixes_the_fields() {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Create(test_id, test_beneficiary(), 1000, 2_000_000),
    test_policy,
    create_tx(2_000_000),
  )
}

test request_creation_requires_ten_minutes_before_target_time() fail {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Create(test_id, test_beneficiary(), 1000, 1_500_000),
    test_policy,
    create_tx(1_500_000),
  )
}

test finalization_mints_one_token_to_the_fixed_beneficiary() {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Finalize(test_id, 1001, 42, test_hash, test_signature),
    test_policy,
    finalize_tx(),
  )
}

test finalization_rejects_an_altered_oracle_report() fail {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Finalize(test_id, 1001, 43, test_hash, test_signature),
    test_policy,
    finalize_tx(),
  )
}

fn cancel_tx(valid_from: Int, recipient: Address) -> Transaction {
  let marker = artifact_request_types.marker_name(test_id)
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: test_ref(),
        output: Output {
          address: address.from_script(test_request_script),
          value: assets.from_lovelace(2_000_000)
            |> assets.add(test_policy, marker, 1),
          datum: InlineDatum(test_request(test_policy)),
          reference_script: None,
        },
      },
    ],
    outputs: [
      Output {
        address: recipient,
        value: assets.from_lovelace(2_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    mint: assets.from_asset(test_policy, marker, -1),
    validity_range: interval.between(valid_from, valid_from + 99),
  }
}

test cancellation_burns_the_request_marker_only_after_deadline() {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Cancel(test_id),
    test_policy,
    cancel_tx(3_800_001, test_beneficiary()),
  )
}

test rejects_cancellation_before_the_deadline() fail {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Cancel(test_id),
    test_policy,
    cancel_tx(3_799_900, test_beneficiary()),
  )
}

test cancellation_cannot_redirect_the_locked_ada() fail {
  artifact_request_policy.mint(
    test_reward_policy,
    test_request_script,
    test_oracle_key,
    0,
    Cancel(test_id),
    test_policy,
    cancel_tx(
      3_800_001,
      address.from_verification_key(
        #"77777777777777777777777777777777777777777777777777777777",
      ),
    ),
  )
}

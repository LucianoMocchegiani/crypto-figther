use aiken/collection/list
use aiken/interval
use cardano/address
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}
use artifact_oracle
use artifact_randomness
use artifact_request_types

validator artifact_request {
  spend(
    datum: Option<artifact_request_types.Datum>,
    action: artifact_request_types.Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect  
        Some(artifact_request_types.Request {
          request_id,
          beneficiary,
          request_policy,
          oracle_key,
          network_id,
          target_slot,
          report_deadline,
          ..
        })
      = datum
    expect Some(input) = list.find(
      tx.inputs,
      fn(input) { input.output_reference == own_ref },
    )
    let marker = artifact_request_types.marker_name(request_id)
    expect assets.quantity_of(input.output.value, request_policy, marker) == 1
    expect
      !list.any(
        tx.outputs,
        fn(output) { output.address == input.output.address },
      )

    when action is {
      artifact_request_types.Finalize(
        block_slot,
        block_height,
        block_hash,
        signature,
      ) -> {
        let seed = artifact_randomness.derive_seed(request_id, block_hash)
        and {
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
          artifact_request_types.signed_by(beneficiary, tx.extra_signatories),
          assets.quantity_of(tx.mint, request_policy, marker) == -1,
          assets.quantity_of(tx.mint, request_policy, seed) == 1,
          artifact_request_types.quantity_at_address(
            tx,
            beneficiary,
            request_policy,
            seed,
          ) == 1,
          artifact_request_types.lovelace_at_address(tx, beneficiary) >= assets.lovelace_of(
            input.output.value,
          ),
        }
      }
      artifact_request_types.Cancel -> and {
          interval.is_entirely_after(tx.validity_range, report_deadline),
          assets.quantity_of(tx.mint, request_policy, marker) == -1,
          assets.quantity_of(tx.mint, request_policy, request_id) == 0,
          artifact_request_types.lovelace_at_address(tx, beneficiary) >= assets.lovelace_of(
            input.output.value,
          ),
        }
    }
  }

  else(_) {
    fail
  }
}

const test_policy = #"11111111111111111111111111111111111111111111111111111111"

const test_beneficiary_key =
  #"22222222222222222222222222222222222222222222222222222222"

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

const test_request_script =
  #"44444444444444444444444444444444444444444444444444444444"

fn test_ref() -> OutputReference {
  OutputReference {
    transaction_id: #"5555555555555555555555555555555555555555555555555555555555555555",
    output_index: 0,
  }
}

fn test_datum() -> artifact_request_types.Datum {
  artifact_request_types.Request {
    request_id: test_id,
    beneficiary: address.from_verification_key(test_beneficiary_key),
    reward_policy: #"66666666666666666666666666666666666666666666666666666666",
    request_policy: test_policy,
    oracle_key: test_oracle_key,
    network_id: 0,
    target_slot: 1000,
    target_time: 2_000_000,
    report_deadline: 3_800_000,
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
          datum: InlineDatum(test_datum()),
          reference_script: None,
        },
      },
    ],
    outputs: [
      Output {
        address: address.from_verification_key(test_beneficiary_key),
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

test request_validator_allows_a_signed_valid_report_and_one_nft() {
  artifact_request.spend(
    Some(test_datum()),
    artifact_request_types.Finalize(1001, 42, test_hash, test_signature),
    test_ref(),
    finalize_tx(),
  )
}

test request_validator_rejects_a_report_without_beneficiary_signature() fail {
  let tx = Transaction { ..finalize_tx(), extra_signatories: [] }
  artifact_request.spend(
    Some(test_datum()),
    artifact_request_types.Finalize(1001, 42, test_hash, test_signature),
    test_ref(),
    tx,
  )
}

test request_validator_allows_cancellation_only_after_the_deadline() {
  let marker = artifact_request_types.marker_name(test_id)
  let tx = Transaction {
    ..finalize_tx(),
    outputs: [
      Output {
        address: address.from_verification_key(test_beneficiary_key),
        value: assets.from_lovelace(2_000_000),
        datum: NoDatum,
        reference_script: None,
      },
    ],
    mint: assets.from_asset(test_policy, marker, -1),
    validity_range: interval.between(3_800_001, 3_800_100),
  }
  artifact_request.spend(
    Some(test_datum()),
    artifact_request_types.Cancel,
    test_ref(),
    tx,
  )
}

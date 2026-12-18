use aiken/collection/list
use aiken/crypto
use aiken/primitive/bytearray
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Input, Output, Transaction}

pub type Datum {
  Request {
    request_id: AssetName,
    beneficiary: Address,
    reward_policy: PolicyId,
    request_policy: PolicyId,
    oracle_key: ByteArray,
    network_id: Int,
    target_slot: Int,
    target_time: Int,
    report_deadline: Int,
  }
}

pub type Action {
  Finalize(Int, Int, ByteArray, ByteArray)
  Cancel
}

pub fn marker_name(request_id: AssetName) -> AssetName {
  crypto.blake2b_256(
    bytearray.concat(
      bytearray.from_string(@"crypto-fighter/artifact-request/v1"),
      request_id,
    ),
  )
}

test request_marker_matches_offchain_vector() {
  marker_name(
    #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  ) == #"e054f836c0b20ecef09e7cd23e4f7c50c53ffa975be9d1879cf821af379a769e"
}

pub fn signed_by(beneficiary: Address, signatories: List<ByteArray>) -> Bool {
  when beneficiary.payment_credential is {
    VerificationKey(key_hash) -> list.has(signatories, key_hash)
    _ -> False
  }
}

pub fn quantity_at_address(
  tx: Transaction,
  address: Address,
  policy_id: PolicyId,
  asset_name: AssetName,
) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      if output.address == address {
        total + assets.quantity_of(output.value, policy_id, asset_name)
      } else {
        total
      }
    },
  )
}

pub fn lovelace_at_address(tx: Transaction, address: Address) -> Int {
  list.foldl(
    tx.outputs,
    0,
    fn(output, total) {
      if output.address == address {
        total + assets.lovelace_of(output.value)
      } else {
        total
      }
    },
  )
}

pub fn ticket_input_quantity(
  inputs: List<Input>,
  address: Address,
  policy_id: PolicyId,
  asset_name: AssetName,
) -> Int {
  list.foldl(
    inputs,
    0,
    fn(input, total) {
      if input.output.address == address {
        total + assets.quantity_of(input.output.value, policy_id, asset_name)
      } else {
        total
      }
    },
  )
}

pub fn request_input(tx: Transaction, script_hash: ByteArray) -> Option<Input> {
  list.find(
    tx.inputs,
    fn(input) { input.output.address.payment_credential == Script(script_hash) },
  )
}

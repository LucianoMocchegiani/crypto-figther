use aiken/crypto
use aiken/primitive/bytearray
use cardano/transaction.{OutputReference}

pub fn loan_id(reference: OutputReference) -> ByteArray {
  let preimage = bytearray.concat(
    bytearray.concat(
      bytearray.from_string(@"crypto-fighter/loan-id/v1"),
      reference.transaction_id
    ),
    bytearray.from_int_big_endian(reference.output_index, 8)
  )
  let digest = crypto.blake2b_256(preimage)
  digest
}

pub fn reward_name(id: ByteArray, role: ByteArray) -> ByteArray {
  expect bytearray.length(id) == 32
  expect bytearray.length(role) == 1
  crypto.blake2b_256(
    bytearray.concat(
      bytearray.concat(bytearray.from_string(@"crypto-fighter/loan-reward/v1"), id),
      role
    )
  )
}

test loan_and_role_names_match_offchain_vector() {
  let id = loan_id(OutputReference {
    transaction_id: #"6666666666666666666666666666666666666666666666666666666666666666",
    output_index: 7,
  })
  id == #"c4b72a2e0b8b106d98d13ee12d28bdb82c36758f1308d03ded78bfa0e32e937d"
    && reward_name(id, #"00") == #"64d96d83f6b23467944cc67bb4723a9b5941d0b00efe6b0fcdee29b326f6cec5"
    && reward_name(id, #"01") == #"ad5fc52090684c6a6a13ac9bbd39bfc7aa21f3b743e96381cb0e8e3057ddca96"
}

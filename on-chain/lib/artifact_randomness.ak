use aiken/crypto
use aiken/primitive/bytearray

pub fn derive_seed(request_id: ByteArray, block_hash: ByteArray) -> ByteArray {
  expect bytearray.length(request_id) == 32
  expect bytearray.length(block_hash) == 32
  crypto.blake2b_256(
    bytearray.concat(
      bytearray.concat(bytearray.from_string(@"crypto-fighter/artifact-seed/v1"), request_id),
      block_hash
    )
  )
}

test seed_matches_offchain_vector() {
  derive_seed(
    #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    #"3333333333333333333333333333333333333333333333333333333333333333",
  ) == #"98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141"
}

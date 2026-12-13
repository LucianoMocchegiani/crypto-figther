use aiken/crypto
use aiken/primitive/bytearray

pub fn derive_seed(request_id: ByteArray, block_hash: ByteArray) -> ByteArray {
  expect bytearray.length(request_id) == 32
  expect bytearray.length(block_hash) == 32
  crypto.blake2b_256(
    bytearray.concat(
      bytearray.concat(bytearray.from_string(@"crypto-fighter/weapon-seed/v2"), request_id),
      block_hash
    )
  )
}

test seed_matches_offchain_vector() {
  derive_seed(
    #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    #"3333333333333333333333333333333333333333333333333333333333333333",
  ) == #"464ebf7012014b85d8bfeb39d688215fe4a64210c9c3e17003a431d3274bb830"
}

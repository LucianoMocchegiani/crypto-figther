use aiken/crypto.{verify_ed25519_signature}
use aiken/primitive/bytearray

const report_domain = @"crypto-fighter/artifact-oracle/v1"
const max_u64 = 18_446_744_073_709_551_615

pub fn message(
  network_id: Int,
  request_id: ByteArray,
  target_slot: Int,
  block_slot: Int,
  block_height: Int,
  block_hash: ByteArray,
) -> ByteArray {
  expect network_id >= 0 && network_id <= 15
  expect bytearray.length(request_id) == 32
  expect target_slot >= 0 && target_slot <= max_u64
  expect block_slot >= 0 && block_slot <= max_u64
  expect block_height >= 0 && block_height <= max_u64
  expect bytearray.length(block_hash) == 32
  let prefix = bytearray.concat(
    bytearray.from_string(report_domain),
    bytearray.from_int_big_endian(network_id, 1)
  )
  let with_request = bytearray.concat(prefix, request_id)
  let with_target = bytearray.concat(with_request, bytearray.from_int_big_endian(target_slot, 8))
  let with_slot = bytearray.concat(with_target, bytearray.from_int_big_endian(block_slot, 8))
  let with_height = bytearray.concat(with_slot, bytearray.from_int_big_endian(block_height, 8))
  bytearray.concat(with_height, block_hash)
}

pub fn verify_report(
  public_key: ByteArray,
  signature: ByteArray,
  network_id: Int,
  request_id: ByteArray,
  target_slot: Int,
  block_slot: Int,
  block_height: Int,
  block_hash: ByteArray,
) -> Bool {
  if bytearray.length(public_key) != 32 || bytearray.length(signature) != 64 || block_slot < target_slot {
    False
  } else {
    verify_ed25519_signature(
      public_key,
      message(network_id, request_id, target_slot, block_slot, block_height, block_hash),
      signature,
    )
  }
}

const request_id = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
const block_hash = #"3333333333333333333333333333333333333333333333333333333333333333"
const public_key = #"d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a"
const signature = #"0001003f12c6381a7749c73abe618ab732f545460589df085b2b8e0d2986efde5faea2aa296c03b119727cbb1591ee9b865c63dcde278445205f9a191aa74604"

test message_matches_offchain_vector() {
  bytearray.to_hex(message(0, request_id, 1000, 1001, 42, block_hash))
    == @"63727970746F2D666967687465722F61727469666163742D6F7261636C652F763100AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA00000000000003E800000000000003E9000000000000002A3333333333333333333333333333333333333333333333333333333333333333"
}

test verifies_deterministic_ed25519_report_signature() {
  verify_report(public_key, signature, 0, request_id, 1000, 1001, 42, block_hash)
}

test rejects_signature_for_altered_report() {
  !verify_report(public_key, signature, 0, request_id, 1000, 1001, 43, block_hash)
}

test rejects_malformed_signature_length() {
  !verify_report(public_key, #"00", 0, request_id, 1000, 1001, 42, block_hash)
}

test rejects_block_before_target_slot() {
  !verify_report(public_key, signature, 0, request_id, 1000, 999, 42, block_hash)
}

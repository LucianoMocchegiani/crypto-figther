import { blake2b } from "blakejs";

const SEED_DOMAIN = new TextEncoder().encode("crypto-fighter/weapon-seed/v2");
const REQUEST_MARKER_DOMAIN = new TextEncoder().encode("crypto-fighter/weapon-request/v1");
const HEX_32 = /^[0-9a-f]{64}$/i;

function bytes(hex: string, field: string): Uint8Array {
  if (!HEX_32.test(hex)) throw new Error(`${field} must be exactly 32 bytes of hex.`);
  return Uint8Array.from(hex.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
}

function hex(value: Uint8Array): string {
  return Array.from(value, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Derive the request's weapon seed from its fixed future Cardano block hash. */
export function deriveWeaponRequestMarker(requestId: string): string {
  return hex(blake2b(
    new Uint8Array([...REQUEST_MARKER_DOMAIN, ...bytes(requestId, "requestId")]),
    undefined,
    32,
  ));
}

export function deriveWeaponSeed(requestId: string, blockHash: string): string {
  return hex(blake2b(
    new Uint8Array([...SEED_DOMAIN, ...bytes(requestId, "requestId"), ...bytes(blockHash, "blockHash")]),
    undefined,
    32,
  ));
}

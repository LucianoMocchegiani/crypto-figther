const REPORT_DOMAIN = new TextEncoder().encode("crypto-fighter/artifact-oracle/v1");
const HEX_32 = /^[0-9a-f]{64}$/i;
const U64_MAX = 0xffff_ffff_ffff_ffffn;

export type ArtifactOracleReport = {
  networkId: number;
  requestId: string;
  targetSlot: bigint;
  blockSlot: bigint;
  blockHeight: bigint;
  blockHash: string;
};

function fixedHex(value: string, field: string): Uint8Array {
  if (!HEX_32.test(value)) throw new Error(`${field} must be exactly 32 bytes of hex.`);
  return Uint8Array.from(value.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
}

function u64(value: bigint, field: string): Uint8Array {
  if (value < 0n || value > U64_MAX) throw new Error(`${field} must fit an unsigned 64-bit integer.`);
  const bytes = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) {
    bytes[i] = Number(value & 0xffn);
    value >>= 8n;
  }
  return bytes;
}

export function artifactOracleMessage(report: ArtifactOracleReport): Uint8Array {
  if (!Number.isInteger(report.networkId) || report.networkId < 0 || report.networkId > 15) {
    throw new Error("networkId must be a Cardano network id (0-15).");
  }
  const fields = [
    fixedHex(report.requestId, "requestId"),
    u64(report.targetSlot, "targetSlot"),
    u64(report.blockSlot, "blockSlot"),
    u64(report.blockHeight, "blockHeight"),
    fixedHex(report.blockHash, "blockHash"),
  ];
  const message = new Uint8Array(REPORT_DOMAIN.length + 1 + fields.reduce((n, field) => n + field.length, 0));
  message.set(REPORT_DOMAIN);
  message[REPORT_DOMAIN.length] = report.networkId;
  let offset = REPORT_DOMAIN.length + 1;
  for (const field of fields) {
    message.set(field, offset);
    offset += field.length;
  }
  return message;
}

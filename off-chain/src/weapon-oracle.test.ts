import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";

import { weaponOracleMessage } from "./weapon-oracle.js";

const report = {
  networkId: 0,
  requestId: "aa".repeat(32),
  targetSlot: 1000n,
  blockSlot: 1001n,
  blockHeight: 42n,
  blockHash: "33".repeat(32),
};
const publicKey = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const signature = "2c231684f55435eddf5cdcd76c99075cdacba8222c704430005a9fb47e2ebc84568bc748b9654fc99c30eb76e75631194dc6c16b03963eb00c0fa83e6a497007";
const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");

const bytes = (hex: string) => Buffer.from(hex, "hex");

describe("weapon oracle report encoding", () => {
  it("matches the signed canonical encoding and verifies the Ed25519 vector", () => {
    const message = weaponOracleMessage(report);
    expect(Buffer.from(message).toString("hex")).toBe("63727970746f2d666967687465722f776561706f6e2d6f7261636c652f763100aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa00000000000003e800000000000003e9000000000000002a3333333333333333333333333333333333333333333333333333333333333333");
    const key = createPublicKey({ key: Buffer.concat([spkiPrefix, bytes(publicKey)]), format: "der", type: "spki" });
    expect(verify(null, message, key, bytes(signature))).toBe(true);
  });

  it("binds every signed field and rejects malformed integers", () => {
    const key = createPublicKey({ key: Buffer.concat([spkiPrefix, bytes(publicKey)]), format: "der", type: "spki" });
    const changed = [
      { ...report, networkId: 1 },
      { ...report, requestId: "bb".repeat(32) },
      { ...report, targetSlot: 999n },
      { ...report, blockSlot: 1002n },
      { ...report, blockHeight: 43n },
      { ...report, blockHash: "44".repeat(32) },
    ];
    for (const altered of changed) {
      expect(verify(null, weaponOracleMessage(altered), key, bytes(signature))).toBe(false);
    }
    expect(() => weaponOracleMessage({ ...report, targetSlot: -1n })).toThrow(/unsigned 64-bit/);
    expect(() => weaponOracleMessage({ ...report, networkId: 16 })).toThrow(/network id/);
  });

  it("uses raw Ed25519 signatures compatible with Cardano/Aiken", () => {
    const seed = bytes("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
    const privateKey = createPrivateKey({
      key: Buffer.concat([bytes("302e020100300506032b657004220420"), seed]),
      format: "der",
      type: "pkcs8",
    });
    const generated = sign(null, weaponOracleMessage(report), privateKey);
    expect(generated.toString("hex")).toBe(signature);
    expect(createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("hex")).toBe(publicKey);
  });
});

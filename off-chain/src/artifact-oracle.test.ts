import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";

import { artifactOracleMessage } from "./artifact-oracle.js";
import { firstBlockAtOrAfter, oraclePublicKey, pickOracleReport, signArtifactOracleReport } from "./artifact-oracle-service.js";

const report = {
  networkId: 0,
  requestId: "aa".repeat(32),
  targetSlot: 1000n,
  blockSlot: 1001n,
  blockHeight: 42n,
  blockHash: "33".repeat(32),
};
const publicKey = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const signature = "0001003f12c6381a7749c73abe618ab732f545460589df085b2b8e0d2986efde5faea2aa296c03b119727cbb1591ee9b865c63dcde278445205f9a191aa74604";
const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");

const bytes = (hex: string) => Buffer.from(hex, "hex");

describe("artifact oracle report encoding", () => {
  it("matches the signed canonical encoding and verifies the Ed25519 vector", () => {
    const message = artifactOracleMessage(report);
    expect(Buffer.from(message).toString("hex")).toBe("63727970746f2d666967687465722f61727469666163742d6f7261636c652f763100aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa00000000000003e800000000000003e9000000000000002a3333333333333333333333333333333333333333333333333333333333333333");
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
      expect(verify(null, artifactOracleMessage(altered), key, bytes(signature))).toBe(false);
    }
    expect(() => artifactOracleMessage({ ...report, targetSlot: -1n })).toThrow(/unsigned 64-bit/);
    expect(() => artifactOracleMessage({ ...report, networkId: 16 })).toThrow(/network id/);
  });

  it("derives the oracle public key from the Ed25519 seed", () => {
    expect(oraclePublicKey("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60")).toBe(publicKey);
    expect(() => oraclePublicKey("zz")).toThrow(/32 bytes/);
  });

  it("signs the same report the vector verifies", () => {
    const seed = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
    expect(signArtifactOracleReport(report, seed)).toBe(signature);
  });

  it("uses raw Ed25519 signatures compatible with Cardano/Aiken", () => {
    const seed = bytes("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
    const privateKey = createPrivateKey({
      key: Buffer.concat([bytes("302e020100300506032b657004220420"), seed]),
      format: "der",
      type: "pkcs8",
    });
    const generated = sign(null, artifactOracleMessage(report), privateKey);
    expect(generated.toString("hex")).toBe(signature);
    expect(createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("hex")).toBe(publicKey);
  });
});

describe("artifact oracle report policy", () => {
  const request = { requestId: "aa".repeat(32), networkId: 0, targetSlot: 1000n };
  const block = { hash: "33".repeat(32), slot: 1001n, height: 42n, confirmations: 0 };
  const latestAt = (height: bigint) => ({ hash: "44".repeat(32), slot: 1100n, height, confirmations: 0 });

  it("reports the first block at or after the target slot once confirmed", () => {
    expect(pickOracleReport(request, block, latestAt(52n))).toEqual({
      networkId: 0, requestId: "aa".repeat(32), targetSlot: 1000n, blockSlot: 1001n, blockHeight: 42n, blockHash: "33".repeat(32),
    });
  });

  it("rejects a block before the target slot and one without enough confirmations", () => {
    expect(() => pickOracleReport(request, { ...block, slot: 999n }, latestAt(52n))).toThrow(/anterior/);
    expect(() => pickOracleReport(request, block, latestAt(51n))).toThrow(/confirmaciones/);
  });

  it("resolves the first block at the target slot from the indexer", async () => {
    const provider = { get: async (url: string) => {
      if (url === "blocks/slot/1000") return { hash: "33".repeat(32), slot: 1000, height: 42, confirmations: 3 };
      throw new Error("404");
    } };
    expect(await firstBlockAtOrAfter(provider, 1000n)).toEqual({ hash: "33".repeat(32), slot: 1000n, height: 42n, confirmations: 3 });
  });

  it("walks back from the tip when the target slot produced no block", async () => {
    const at = (slot: number, height: number) => ({ hash: String(slot).padStart(64, "0"), slot, height, confirmations: 0 });
    const tip = at(1205, 65);
    const provider = { get: async (url: string) => {
      if (url === "blocks/slot/1000") throw new Error("404");
      if (url === "blocks/latest") return tip;
      if (url === `blocks/${tip.hash}/previous`) return [at(1003, 63), at(1000, 62), at(990, 61)];
      throw new Error(`unexpected ${url}`);
    } };
    expect(await firstBlockAtOrAfter(provider, 1001n)).toEqual({ hash: at(1003, 63).hash, slot: 1003n, height: 63n, confirmations: 0 });
  });

  it("does not report before the target slot is reached on chain", async () => {
    const provider = { get: async (url: string) => {
      if (url === "blocks/slot/1000") throw new Error("404");
      return { hash: "44".repeat(32), slot: 900, height: 60, confirmations: 0 };
    } };
    await expect(firstBlockAtOrAfter(provider, 1000n)).rejects.toThrow(/no se alcanzó/);
  });
});

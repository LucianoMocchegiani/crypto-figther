import { describe, expect, it } from "vitest";

import { deriveArtifactRequestMarker, deriveArtifactSeed } from "./artifact-randomness.js";

describe("future-block artifact randomness", () => {
  it("matches the on-chain request-marker vector", () => {
    expect(deriveArtifactRequestMarker("aa".repeat(32))).toBe(
      "e054f836c0b20ecef09e7cd23e4f7c50c53ffa975be9d1879cf821af379a769e",
    );
    expect(() => deriveArtifactRequestMarker("aa")).toThrow(/32 bytes/);
  });

  it("matches the on-chain BLAKE2b-256 vector", () => {
    expect(deriveArtifactSeed("aa".repeat(32), "33".repeat(32))).toBe(
      "98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141",
    );
  });

  it("binds the future block to one request and validates fixed-size inputs", () => {
    expect(deriveArtifactSeed("bb".repeat(32), "33".repeat(32))).not.toBe(
      deriveArtifactSeed("aa".repeat(32), "33".repeat(32)),
    );
    expect(() => deriveArtifactSeed("aa", "33".repeat(32))).toThrow(/32 bytes/);
    expect(() => deriveArtifactSeed("aa".repeat(32), "33")).toThrow(/32 bytes/);
  });
});

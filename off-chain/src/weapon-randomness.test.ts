import { describe, expect, it } from "vitest";

import { deriveWeaponRequestMarker, deriveWeaponSeed } from "./weapon-randomness.js";

describe("future-block weapon randomness", () => {
  it("matches the on-chain request-marker vector", () => {
    expect(deriveWeaponRequestMarker("aa".repeat(32))).toBe(
      "453735abb79e7d0b8b6d9eba3c9256df58247ad065a98427fc598a92ea80e21e",
    );
    expect(() => deriveWeaponRequestMarker("aa")).toThrow(/32 bytes/);
  });

  it("matches the on-chain BLAKE2b-256 vector", () => {
    expect(deriveWeaponSeed("aa".repeat(32), "33".repeat(32))).toBe(
      "464ebf7012014b85d8bfeb39d688215fe4a64210c9c3e17003a431d3274bb830",
    );
  });

  it("binds the future block to one request and validates fixed-size inputs", () => {
    expect(deriveWeaponSeed("bb".repeat(32), "33".repeat(32))).not.toBe(
      deriveWeaponSeed("aa".repeat(32), "33".repeat(32)),
    );
    expect(() => deriveWeaponSeed("aa", "33".repeat(32))).toThrow(/32 bytes/);
    expect(() => deriveWeaponSeed("aa".repeat(32), "33")).toThrow(/32 bytes/);
  });
});

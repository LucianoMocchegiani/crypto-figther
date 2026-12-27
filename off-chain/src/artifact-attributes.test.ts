import { createHash } from "node:crypto";
import { blake2b } from "blakejs";
import { describe, expect, it } from "vitest";

import {
  ARTIFACT_ABILITY_NAMES,
  ARTIFACT_FORMS,
  ARTIFACT_SLOTS,
  ARTIFACT_STAT_NAMES,
  artifactArt,
  artifactNftMetadata,
  deriveArtifactAttributes,
} from "./artifact-attributes.js";

const seed = (index: number): string =>
  Buffer.from(blake2b(new TextEncoder().encode(`test-seed/${index}`), undefined, 32)).toString("hex");

describe("deterministic artifact attributes", () => {
  it("is a pure function of the seed", () => {
    for (let index = 0; index < 20; index += 1) {
      expect(deriveArtifactAttributes(seed(index))).toEqual(deriveArtifactAttributes(seed(index)));
    }
    expect(deriveArtifactAttributes(seed(0))).not.toEqual(deriveArtifactAttributes(seed(1)));
  });

  it("rejects seeds that are not 32 bytes of hex", () => {
    expect(() => deriveArtifactAttributes("aa")).toThrow(/32 bytes/);
    expect(() => deriveArtifactAttributes("zz".repeat(32))).toThrow(/32 bytes/);
  });

  it("keeps every drawn value inside the artifact's catalogue", () => {
    for (let index = 0; index < 500; index += 1) {
      const { slot, form, stats, ability } = deriveArtifactAttributes(seed(index));
      expect(ARTIFACT_SLOTS).toContain(slot);
      expect(ARTIFACT_FORMS[slot]).toContain(form);
      expect(Object.keys(stats).sort()).toEqual([...ARTIFACT_STAT_NAMES[slot]].sort());
      for (const level of Object.values(stats)) expect([0, 1, 2, 3]).toContain(level);
      if (ability !== null) {
        expect([1, 2, 3]).toContain(ability.tier);
        expect(ARTIFACT_ABILITY_NAMES[form][ability.tier]).toContain(ability.name);
      }
    }
  });

  it("follows the declared weights: slots even, low levels common, tier III rare", () => {
    const counts = { slot: new Map<string, number>(), level: new Map<number, number>(), tier: new Map<number, number>() };
    const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1);
    const runs = 4000;
    for (let index = 0; index < runs; index += 1) {
      const { slot, stats, ability } = deriveArtifactAttributes(seed(index));
      bump(counts.slot, slot);
      for (const level of Object.values(stats)) bump(counts.level, level);
      bump(counts.tier, ability?.tier ?? 0);
    }
    // Slot is uniform over the four artifacts.
    for (const slot of ARTIFACT_SLOTS) {
      expect(counts.slot.get(slot)!).toBeGreaterThan(runs * 0.2);
      expect(counts.slot.get(slot)!).toBeLessThan(runs * 0.3);
    }
    // Expected level shares: 15% absent, 50% I, 28% II, 7% III.
    const levels = counts.level;
    const total = [...levels.values()].reduce((sum, value) => sum + value, 0);
    expect(levels.get(0)! / total).toBeCloseTo(0.15, 1);
    expect(levels.get(1)! / total).toBeCloseTo(0.5, 1);
    expect(levels.get(2)! / total).toBeCloseTo(0.28, 1);
    expect(levels.get(3)! / total).toBeCloseTo(0.07, 1);
    expect(levels.get(1)!).toBeGreaterThan(levels.get(2)!);
    expect(levels.get(2)!).toBeGreaterThan(levels.get(3)!);
    // Ability grades share the statistic weights: 15% absent, 50% I, 28% II, 7% III.
    expect(counts.tier.get(0)! / runs).toBeCloseTo(0.15, 1);
    expect(counts.tier.get(1)! / runs).toBeCloseTo(0.5, 1);
    expect(counts.tier.get(2)! / runs).toBeCloseTo(0.28, 1);
    expect(counts.tier.get(3)! / runs).toBeCloseTo(0.07, 1);
  });

  it("gives every form an ability catalogue in all three tiers", () => {
    for (const slot of ARTIFACT_SLOTS) {
      for (const form of ARTIFACT_FORMS[slot]) {
        for (const tier of [1, 2, 3] as const) {
          expect(ARTIFACT_ABILITY_NAMES[form]?.[tier]?.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("uses globally unique ability names, so a name identifies its form and tier", () => {
    const names = Object.values(ARTIFACT_ABILITY_NAMES).flatMap((tiers) => Object.values(tiers).flat());
    expect(new Set(names).size).toBe(names.length);
  });

  it("builds a CIP-25 entry that fits the 64-byte text limit", () => {
    const attributes = deriveArtifactAttributes("98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141");
    const entry = artifactNftMetadata(attributes);
    expect(entry.name).toBe("Wings of Skydance II");
    expect(entry.description).toBe("Artifact - Wings. Ability: skydance II.");
    expect(entry.attributes).toEqual({ slot: "wings", form: "wings", ability: "skydance II" });
    const texts = JSON.stringify(entry).match(/"([^"]*)"/g) ?? [];
    for (const text of texts) expect(Buffer.from(text.slice(1, -1)).length).toBeLessThanOrEqual(64);
  });

  it("embeds the SVG as a chunked data URI and pins its sha256 as imageHash", () => {
    const attributes = deriveArtifactAttributes("98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141");
    const entry = artifactNftMetadata(attributes);
    const art = artifactArt(attributes);
    const chunks = Array.isArray(entry.image) ? entry.image : [entry.image];
    expect(entry.mediaType).toBe("image/svg+xml");
    expect(chunks.join("")).toBe(`data:image/svg+xml;base64,${Buffer.from(art, "utf8").toString("base64")}`);
    expect(entry.imageHash).toBe(createHash("sha256").update(art, "utf8").digest("hex"));
    expect(entry.imageHash).toHaveLength(64);
    for (const part of chunks) expect(Buffer.from(part).length).toBeLessThanOrEqual(64);
  });

  it("draws the same SVG from the same attributes and changes when a stat changes", () => {
    const attributes = deriveArtifactAttributes(seed(3));
    expect(artifactArt(attributes)).toBe(artifactArt(attributes));
    expect(artifactArt(attributes)).not.toBe(artifactArt({ ...attributes, stats: { defense: 3 } }));
    expect(artifactArt(attributes)).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" .*<\/svg>$/);
  });

  it("is pinned to a fixed vector", () => {
    expect(deriveArtifactAttributes("98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141"))
      .toEqual({ slot: "wings", form: "wings", stats: {}, ability: { name: "skydance", tier: 2 } });
  });
});

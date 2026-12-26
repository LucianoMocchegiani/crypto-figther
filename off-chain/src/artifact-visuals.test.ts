import { blake2b } from "blakejs";
import { describe, expect, it } from "vitest";

import { deriveArtifactAttributes } from "./artifact-attributes.js";
import {
  GENERATOR_VERSION,
  VISUAL_FAMILIES,
  VISUAL_MATERIALS,
  VISUAL_ORNAMENT_TIERS,
  VISUAL_PALETTES,
  VISUAL_RUNES,
  VISUAL_VARIANTS,
  buildVisualManifest,
  deriveVisualSeed,
  deriveVisualTraits,
  visualManifestHash,
} from "./artifact-visuals.js";

const seed = (index: number): string =>
  Buffer.from(blake2b(new TextEncoder().encode(`test-seed/${index}`), undefined, 32)).toString("hex");

const PINNED_SEED = "98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141";

describe("deterministic artifact visuals", () => {
  it("derives a 32-byte visualSeed that is a pure function of the seed", () => {
    expect(deriveVisualSeed(PINNED_SEED)).toMatch(/^[0-9a-f]{64}$/);
    for (let index = 0; index < 20; index += 1) {
      expect(deriveVisualSeed(seed(index))).toBe(deriveVisualSeed(seed(index)));
    }
    expect(deriveVisualSeed(seed(0))).not.toBe(deriveVisualSeed(seed(1)));
  });

  it("rejects seeds and visual seeds that are not 32 bytes of hex", () => {
    expect(() => deriveVisualSeed("aa")).toThrow(/32 bytes/);
    expect(() => deriveVisualTraits("aa", "axe")).toThrow(/32 bytes/);
    expect(() => deriveVisualTraits(deriveVisualSeed(PINNED_SEED), "not-a-family")).toThrow(/unknown visual family/);
  });

  it("keeps every drawn value inside the visual catalogue", () => {
    for (let index = 0; index < 500; index += 1) {
      const traits = deriveVisualTraits(deriveVisualSeed(seed(index)), "axe");
      expect(VISUAL_PALETTES).toContain(traits.palette);
      expect(VISUAL_MATERIALS).toContain(traits.material);
      expect(VISUAL_MATERIALS).toContain(traits.accent);
      expect(traits.accent).not.toBe(traits.material);
      expect(VISUAL_RUNES).toContain(traits.runes);
      expect(VISUAL_ORNAMENT_TIERS).toContain(traits.ornament);
      expect(traits.variant2d).toBeLessThan(VISUAL_VARIANTS);
      expect(traits.variant3d).toBeLessThan(VISUAL_VARIANTS);
    }
  });

  it("covers the eight weapon forms as families", () => {
    for (const family of ["axe", "sword", "dual-daggers", "spear", "bow", "hammer", "staff", "wand"]) {
      expect(VISUAL_FAMILIES).toContain(family);
    }
  });

  it("does not read the gameplay attributes", () => {
    // deriveVisualTraits takes only the visualSeed and the family, never the attributes:
    // the visual traits of a seed cannot move when the gameplay derivation changes.
    for (let index = 0; index < 50; index += 1) {
      const visualSeed = deriveVisualSeed(seed(index));
      expect(deriveVisualTraits(visualSeed, "axe")).toEqual(deriveVisualTraits(visualSeed, "axe"));
      expect(deriveArtifactAttributes(seed(index)).form).toBeTruthy();
    }
  });

  it("is pinned to a fixed vector and a fixed manifest hash", () => {
    expect(deriveVisualSeed(PINNED_SEED)).toBe(
      "0d2d8d90cd2c3dc2e28aa44385b502819e4b83cadfe453f6b5d92fcd37c1c20d",
    );
    const manifest = buildVisualManifest(PINNED_SEED, "axe");
    expect(manifest).toEqual({
      version: 1,
      generatorVersion: "artifact-visual/1",
      artifactId: PINNED_SEED,
      visualSeed: "0d2d8d90cd2c3dc2e28aa44385b502819e4b83cadfe453f6b5d92fcd37c1c20d",
      family: "axe",
      traits: {
        palette: "violet-gold",
        material: "steel",
        accent: "leather",
        runes: "rune-fang",
        ornament: 1,
        variant2d: 0,
        variant3d: 1,
      },
    });
    expect(manifest.generatorVersion).toBe(GENERATOR_VERSION);
    expect(visualManifestHash(manifest)).toBe(
      "179fbfe91bf07dd29f26c7b327e3f25d74dfb07ac2cd3be2b7ec8409450d0ffc",
    );
  });

  it("has a manifest hash independent of key insertion order", () => {
    const manifest = buildVisualManifest(PINNED_SEED, "axe");
    const reordered = {
      traits: manifest.traits,
      family: manifest.family,
      visualSeed: manifest.visualSeed,
      artifactId: manifest.artifactId,
      generatorVersion: manifest.generatorVersion,
      version: manifest.version,
    } as typeof manifest;
    expect(visualManifestHash(reordered)).toBe(visualManifestHash(manifest));
  });
});

import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { blake2b } from "blakejs";

import { ARTIFACT_FORMS } from "./artifact-attributes.js";

const VISUAL_SEED_DOMAIN = new TextEncoder().encode("crypto-fighter/artifact-visual/v1");
const VISUAL_TRAITS_DOMAIN = new TextEncoder().encode("crypto-fighter/artifact-visual-traits/v1");
const HEX_32 = /^[0-9a-f]{64}$/i;

export const GENERATOR_VERSION = "artifact-visual/1";

/** Every form of the derivation is a visual family; staff and wand included (decision D1). */
export const VISUAL_FAMILIES: readonly string[] = Object.values(ARTIFACT_FORMS).flat();

export const VISUAL_PALETTES = ["violet-gold", "indigo-rune", "purple-cyan", "gold-heavy", "deep-violet"];
export const VISUAL_MATERIALS = ["steel", "bone", "leather", "crystal", "wood", "cloth"];
export const VISUAL_RUNES = ["rune-v", "rune-eye", "rune-fang", "rune-coil", "rune-star"];
/** Decorative density only, never a statistic: 0 = plain, then I, II, III. */
export const VISUAL_ORNAMENT_TIERS = [0, 1, 2, 3] as const;
/** Variant count per family for both the 2D illustration and the 3D model. */
export const VISUAL_VARIANTS = 3;

export interface VisualTraits {
  palette: string;
  material: string;
  accent: string;
  runes: string;
  ornament: number;
  variant2d: number;
  variant3d: number;
}

export interface VisualManifest {
  version: 1;
  generatorVersion: string;
  artifactId: string;
  visualSeed: string;
  family: string;
  traits: VisualTraits;
}

const toBytes = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));

/** Domain-separated from the gameplay attributes so a visual change never invalidates them. */
export function deriveVisualSeed(seed: string): string {
  if (!HEX_32.test(seed)) throw new Error("seed must be exactly 32 bytes of hex.");
  const bytes = new Uint8Array([...VISUAL_SEED_DOMAIN, ...toBytes(seed)]);
  return Buffer.from(blake2b(bytes, undefined, 32)).toString("hex");
}

/**
 * Visual traits, drawn from a single BLAKE2b expansion of the visual seed with the
 * same 16-bit word style the attributes use. Never reads the gameplay attributes.
 */
export function deriveVisualTraits(visualSeed: string, family: string): VisualTraits {
  if (!HEX_32.test(visualSeed)) throw new Error("visualSeed must be exactly 32 bytes of hex.");
  if (!VISUAL_FAMILIES.includes(family)) throw new Error(`unknown visual family: ${family}`);

  const entropy = blake2b(new Uint8Array([...VISUAL_TRAITS_DOMAIN, ...toBytes(visualSeed)]), undefined, 64);
  let offset = 0;
  const next = (): number => {
    const word = (entropy[offset] << 8) | entropy[offset + 1];
    offset += 2;
    return word;
  };
  const pick = <T>(items: readonly T[]): T => items[Math.floor((next() * items.length) / 0x10000)];

  const material = pick(VISUAL_MATERIALS);
  return {
    palette: pick(VISUAL_PALETTES),
    material,
    accent: pick(VISUAL_MATERIALS.filter((candidate) => candidate !== material)),
    runes: pick(VISUAL_RUNES),
    ornament: pick(VISUAL_ORNAMENT_TIERS),
    variant2d: pick(Array.from({ length: VISUAL_VARIANTS }, (_, index) => index)),
    variant3d: pick(Array.from({ length: VISUAL_VARIANTS }, (_, index) => index)),
  };
}

export function buildVisualManifest(seed: string, family: string): VisualManifest {
  const visualSeed = deriveVisualSeed(seed);
  return {
    version: 1,
    generatorVersion: GENERATOR_VERSION,
    artifactId: seed,
    visualSeed,
    family,
    traits: deriveVisualTraits(visualSeed, family),
  };
}

/** Canonical JSON: sorted keys, no whitespace, so the hash does not depend on insertion order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort())
      : item,
  );

export function visualManifestHash(manifest: VisualManifest): string {
  return bytesToHex(sha256(new TextEncoder().encode(canonical(manifest))));
}

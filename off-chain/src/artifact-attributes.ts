import { blake2b } from "blakejs";

const ATTRIBUTES_DOMAIN = new TextEncoder().encode("crypto-fighter/artifact-attributes/v1");
const HEX_32 = /^[0-9a-f]{64}$/i;

export type ArtifactSlot = "weapon" | "armor" | "jewelry" | "wings";
export type StatLevel = 0 | 1 | 2 | 3;
export type AbilityTier = 1 | 2 | 3;

export interface ArtifactAttributes {
  slot: ArtifactSlot;
  form: string;
  /** Keyed by stat name; level 0 means absent. Jewelry and wings/cape have no statistics. */
  stats: Record<string, StatLevel>;
  ability: { name: string; tier: AbilityTier };
}

export const ARTIFACT_SLOTS: readonly ArtifactSlot[] = ["weapon", "armor", "jewelry", "wings"];

export const ARTIFACT_FORMS: Record<ArtifactSlot, readonly string[]> = {
  weapon: ["axe", "sword", "dual-daggers", "spear", "bow", "hammer", "staff", "wand"],
  armor: ["light-armor", "heavy-armor", "cloth-armor"],
  jewelry: ["ring", "necklace", "earring"],
  wings: ["wings", "cape"],
};

export const ARTIFACT_STAT_NAMES: Record<ArtifactSlot, readonly string[]> = {
  weapon: ["attack", "speed", "range"],
  armor: ["defense", "speed"],
  jewelry: [],
  wings: [],
};

export const ARTIFACT_ABILITY_NAMES: Record<ArtifactSlot, readonly string[]> = {
  weapon: ["cleave", "pierce", "flurry"],
  armor: ["thorns", "dodge", "bulwark"],
  jewelry: ["haste", "fury", "focus"],
  wings: ["ward", "aegis", "soar"],
};

/** Out of 100: level 0 = absent, then I, II, III. */
const STAT_LEVEL_WEIGHTS = [15, 50, 28, 7];
/** Out of 100: tiers I, II, III. */
const ABILITY_TIER_WEIGHTS = [60, 30, 10];

function pickWeighted<T>(items: readonly T[], weights: readonly number[], next: () => number): T {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let roll = Math.floor((next() * total) / 0x10000);
  for (let index = 0; index < items.length; index += 1) {
    if (roll < weights[index]) return items[index];
    roll -= weights[index];
  }
  throw new Error("weighted pick out of range");
}

/**
 * Deterministically derive an artifact's slot, form, statistics and ability from
 * the 32-byte seed. Every draw is an independent 16-bit word of a single BLAKE2b
 * expansion of the seed; the game must not choose or alter any of these values.
 */
export function deriveArtifactAttributes(seed: string): ArtifactAttributes {
  if (!HEX_32.test(seed)) throw new Error("seed must be exactly 32 bytes of hex.");
  const seedBytes = Uint8Array.from(seed.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
  const entropy = blake2b(new Uint8Array([...ATTRIBUTES_DOMAIN, ...seedBytes]), undefined, 64);

  let offset = 0;
  const next = (): number => {
    const word = (entropy[offset] << 8) | entropy[offset + 1];
    offset += 2;
    return word;
  };

  const slot = pickWeighted(ARTIFACT_SLOTS, [1, 1, 1, 1], next);
  const form = pickWeighted(ARTIFACT_FORMS[slot], ARTIFACT_FORMS[slot].map(() => 1), next);

  const stats: Record<string, StatLevel> = {};
  for (const name of ARTIFACT_STAT_NAMES[slot]) {
    stats[name] = pickWeighted([0, 1, 2, 3] as const, STAT_LEVEL_WEIGHTS, next);
  }

  const abilityName = pickWeighted(
    ARTIFACT_ABILITY_NAMES[slot],
    ARTIFACT_ABILITY_NAMES[slot].map(() => 1),
    next,
  );
  const tier = pickWeighted([1, 2, 3] as const, ABILITY_TIER_WEIGHTS, next);

  return { slot, form, stats, ability: { name: abilityName, tier } };
}

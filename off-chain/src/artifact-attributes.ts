import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "@noble/hashes/utils";
import { blake2b } from "blakejs";

import type { ArtifactImage } from "./artifact-image.js";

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
  /** Null when the artifact has no ability (same "absent" grade as a level-0 statistic). */
  ability: { name: string; tier: AbilityTier } | null;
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

/** Each ability belongs to a fixed tier; the tier is part of the draw, not an extra roll. Keyed by form. */
export const ARTIFACT_ABILITY_NAMES: Record<string, Record<AbilityTier, readonly string[]>> = {
  axe: { 1: ["cleave", "hew", "shove"], 2: ["rend", "carve", "split"], 3: ["carnage", "executioner"] },
  sword: { 1: ["slash", "lunge", "feint"], 2: ["riposte", "cross-cut", "press"], 3: ["bladestorm", "thousand-cuts"] },
  "dual-daggers": { 1: ["flurry", "stab", "quickstep"], 2: ["eviscerate", "twin-fang", "slip"], 3: ["shadow-dance", "death-mark"] },
  spear: { 1: ["thrust", "pierce", "jab"], 2: ["impale", "sweep", "harpoon"], 3: ["skewer", "spike"] },
  bow: { 1: ["quick-shot", "aimed-shot", "pin"], 2: ["volley", "piercing-shot", "draw"], 3: ["kill-shot", "gale-arrow"] },
  hammer: { 1: ["smash", "crush", "stagger"], 2: ["shatter", "ground-slam", "overpower"], 3: ["cataclysm", "earthbreaker"] },
  staff: { 1: ["arcane-bolt", "flame-lash", "frost-jab"], 2: ["fireball", "shock-bolt", "frost-nova"], 3: ["meteor", "arcane-storm"] },
  wand: { 1: ["spark", "hex", "blink"], 2: ["arcane-burst", "curse", "silence"], 3: ["time-stop", "oblivion"] },
  "light-armor": { 1: ["dodge", "deflect", "step"], 2: ["evade", "counterstep", "acrobat"], 3: ["phantom-step", "mirage"] },
  "heavy-armor": { 1: ["bulwark", "thorns", "block"], 2: ["fortify", "barbs", "ironclad"], 3: ["bastion", "unstoppable"] },
  "cloth-armor": { 1: ["barrier", "meditate", "channel"], 2: ["spell-charge", "mana-flow", "arcane-veil"], 3: ["serenity", "ascendance"] },
  ring: { 1: ["haste", "fury", "focus"], 2: ["zeal", "frenzy", "momentum"], 3: ["overdrive", "apotheosis"] },
  necklace: { 1: ["devotion", "resolve", "clarity"], 2: ["steadfast", "anchor", "shield-of-faith"], 3: ["eternal", "unbreakable"] },
  earring: { 1: ["attune", "whisper", "echo"], 2: ["foresight", "resonance", "read"], 3: ["oracle", "premonition"] },
  wings: { 1: ["ward", "aegis", "soar"], 2: ["shielding", "windward", "skydance"], 3: ["tempest", "seraph"] },
  cape: { 1: ["billow", "sidestep", "flourish"], 2: ["cloak", "gust", "feint-step"], 3: ["whirlwind", "vanishing"] },
};

/** Out of 100: level 0 = absent, then I, II, III. Shared by statistics and the ability grade. */
const LEVEL_WEIGHTS = [15, 50, 28, 7];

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
    stats[name] = pickWeighted([0, 1, 2, 3] as const, LEVEL_WEIGHTS, next);
  }

  const abilityGrade = pickWeighted([0, 1, 2, 3] as const, LEVEL_WEIGHTS, next);
  const names = abilityGrade === 0 ? [] : ARTIFACT_ABILITY_NAMES[form][abilityGrade];
  const ability =
    abilityGrade === 0
      ? null
      : { name: pickWeighted(names, names.map(() => 1), next), tier: abilityGrade };

  return { slot, form, stats, ability };
}

const TIER_LABELS = ["", "I", "II", "III"] as const;

/** Level 0 = absent, then I, II, III. */
const LEVEL_COLOURS = ["#33454a", "#4f7a86", "#8fc3d9", "#eef9ff"] as const;

/**
 * Deterministic SVG of an artifact: the silhouette comes from slot/form, the bars
 * from the statistics and the pips from the ability tier. Nothing else feeds it.
 */
export function artifactArt({ slot, form, stats, ability }: ArtifactAttributes): string {
  const detail = 24 + ([...form].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 16);
  const entries = Object.entries(stats);
  const average = entries.length ? Math.round(entries.reduce((sum, [, level]) => sum + level, 0) / entries.length) : 0;
  const colour = LEVEL_COLOURS[Math.max(1, average)];
  const silhouette: Record<ArtifactSlot, string> = {
    weapon: `<path d="M128 24 L${128 + detail / 1.2} 150 H${128 - detail / 1.2} Z"/>`,
    armor: `<path d="M128 28 L${128 + detail} 58 V146 L128 176 L${128 - detail} 146 V58 Z"/>`,
    jewelry: `<circle cx="128" cy="100" r="${detail}" fill="none" stroke="${colour}" stroke-width="10"/>`,
    wings: `<path d="M128 100 L${128 - detail - 20} 48 L${128 - detail} 130 Z M128 100 L${128 + detail + 20} 48 L${128 + detail} 130 Z"/>`,
  };
  const bars = entries
    .map(([name, level], index) => {
      const y = 182 + index * 20;
      return (
        `<rect x="16" y="${y}" width="${14 + level * 30}" height="12" fill="${LEVEL_COLOURS[level]}"/>` +
        `<text x="132" y="${y + 11}" font-size="11" fill="#9fb8bf">${name} ${TIER_LABELS[level]}</text>`
      );
    })
    .join("");
  const pips = Array.from(
    { length: ability?.tier ?? 0 },
    (_, index) => `<circle cx="${118 + index * 20}" cy="16" r="5" fill="#eef9ff"/>`,
  ).join("");

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">` +
    `<rect width="256" height="256" fill="#0e1416"/>` +
    `<g fill="${LEVEL_COLOURS[Math.max(1, average)]}" color="${LEVEL_COLOURS[Math.max(1, average)]}">${silhouette[slot]}</g>${bars}${pips}</svg>`
  );
}

/** The ledger caps every metadata text at 64 bytes: long strings are split into a list (CIP-25 allows it). */
const METADATA_TEXT_BYTES = 64;

// ASCII only (the data URI is base64), so slicing the string is byte-safe.
function chunk(text: string): string | string[] {
  if (text.length <= METADATA_TEXT_BYTES) return text;
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += METADATA_TEXT_BYTES) {
    chunks.push(text.slice(index, index + METADATA_TEXT_BYTES));
  }
  return chunks;
}

/** "heavy-armor" → "Heavy Armor" */
const prettyForm = (form: string): string =>
  form.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * CIP-25 entry of the minted artifact, written to the auxiliary data of the
 * finalize transaction: it cannot be changed afterwards. The attribute values
 * are display only — the game re-derives them from the seed.
 */
export function artifactNftMetadata(attributes: ArtifactAttributes, visual?: ArtifactImage) {
  const form = prettyForm(attributes.form);
  const stats = Object.entries(attributes.stats)
    .filter(([, level]) => level > 0)
    .map(([name, level]) => `${name} ${TIER_LABELS[level]}`)
    .join(", ");
  const fields = {
    name: attributes.ability
      ? `${form} of ${capitalize(attributes.ability.name)} ${TIER_LABELS[attributes.ability.tier]}`
      : form,
    description: chunk(
      `Artifact - ${form}.` +
        (stats ? ` ${stats}.` : "") +
        ` Ability: ${attributes.ability ? `${attributes.ability.name} ${TIER_LABELS[attributes.ability.tier]}` : "none"}.`,
    ),
    attributes: {
      slot: attributes.slot,
      form: attributes.form,
      ...attributes.stats,
      ability: attributes.ability ? `${attributes.ability.name} ${TIER_LABELS[attributes.ability.tier]}` : "none",
    },
  };
  if (visual) {
    return {
      ...fields,
      mediaType: visual.mediaType,
      image: visual.image,
      imageHash: visual.imageHash,
      visualManifestHash: visual.visualManifestHash,
    };
  }
  // No illustration that family yet: fall back to the geometric placeholder.
  const art = artifactArt(attributes);
  return {
    ...fields,
    mediaType: "image/svg+xml",
    image: chunk(`data:image/svg+xml;base64,${Buffer.from(art, "utf8").toString("base64")}`),
    imageHash: bytesToHex(sha256(new TextEncoder().encode(art))),
  };
}

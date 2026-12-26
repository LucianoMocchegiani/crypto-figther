import { createHash } from "node:crypto";
import * as fs from "node:fs";

import {
  GENERATOR_VERSION,
  VISUAL_FAMILIES,
  VISUAL_MATERIALS,
  VISUAL_ORNAMENT_TIERS,
  VISUAL_PALETTES,
  VISUAL_RUNES,
  VISUAL_VARIANTS,
} from "../src/artifact-visuals";

const source = "off-chain/art/norm";
const root = "..";

const index = {
  version: 1,
  generatorVersion: GENERATOR_VERSION,
  author: "crypto-fighter",
  license: "project-owned (generated assets)",
  source,
  palettes: VISUAL_PALETTES,
  materials: VISUAL_MATERIALS,
  runes: VISUAL_RUNES,
  ornamentTiers: VISUAL_ORNAMENT_TIERS,
  // A family without art is listed with an empty list, so the gap stays visible.
  families: VISUAL_FAMILIES.map((family) => ({
    id: family,
    illustration: Array.from({ length: VISUAL_VARIANTS }, (_, variant) => {
      const file = `${source}/${family}-${variant + 1}.webp`;
      if (!fs.existsSync(`${root}/${file}`)) return null;
      const bytes = fs.readFileSync(`${root}/${file}`);
      return {
        id: `${family}/illustration-${variant + 1}`,
        variant,
        path: file,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        bytes: bytes.length,
      };
    }).filter(Boolean),
  })),
};

fs.mkdirSync(`${root}/art-catalog/v1`, { recursive: true });
fs.writeFileSync(`${root}/art-catalog/v1/index.json`, `${JSON.stringify(index, null, 2)}\n`);
console.log("ok", index.families.filter((f) => f.illustration.length > 0).length, "families with art");

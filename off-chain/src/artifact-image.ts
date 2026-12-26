import * as fs from "node:fs";

import { buildVisualManifest, visualManifestHash } from "./artifact-visuals.js";

const CATALOG_URL = new URL("../../art-catalog/v1/index.json", import.meta.url);
const IMAGE_BASE = "https://lucianomocchegiani.tech/artifact";

export interface ArtifactImage {
  mediaType: string;
  image: string;
  imageHash: string;
  visualManifestHash: string;
}

/**
 * Artwork chosen by the visual traits, addressed by URL: the hash comes from the
 * catalog so the entry pins the exact file. Null when the family has no art yet.
 */
export function artifactImage(seed: string, family: string): ArtifactImage | null {
  const manifest = buildVisualManifest(seed, family);
  const catalog = JSON.parse(fs.readFileSync(CATALOG_URL, "utf8")) as {
    families: { id: string; illustration: { variant: number; sha256: string }[] }[];
  };
  const variants = catalog.families.find((item) => item.id === family)?.illustration ?? [];
  // Variant count is per family today (1 for non-weapon forms), so the draw may miss.
  const entry = variants.find((item) => item.variant === manifest.traits.variant2d) ?? variants[0];
  if (!entry) return null;
  return {
    mediaType: "image/webp",
    image: `${IMAGE_BASE}/${family}-${entry.variant + 1}.webp`,
    imageHash: entry.sha256,
    visualManifestHash: visualManifestHash(manifest),
  };
}

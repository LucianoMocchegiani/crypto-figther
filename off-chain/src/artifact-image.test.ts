import * as fs from "node:fs";
import { describe, expect, it } from "vitest";

import { artifactNftMetadata, deriveArtifactAttributes } from "./artifact-attributes.js";
import { artifactImage } from "./artifact-image.js";
import { buildVisualManifest, visualManifestHash } from "./artifact-visuals.js";

const catalog = JSON.parse(fs.readFileSync("../art-catalog/v1/index.json", "utf8"));
const SEED = "98833cd7aa37b0c5a6887e78bb51cce8dbd6efccc934581c6ebcb8a353695141";

describe("artifact illustration", () => {
  it("addresses the webp whose sha256 the catalog pins", () => {
    const visual = artifactImage(SEED, "axe")!;
    const manifest = buildVisualManifest(SEED, "axe");
    const variant = manifest.traits.variant2d + 1;
    const entry = catalog.families
      .find((family: { id: string }) => family.id === "axe")
      .illustration.find((item: { variant: number }) => item.variant === variant - 1);
    expect(visual.mediaType).toBe("image/webp");
    expect(visual.image).toBe(`https://lucianomocchegiani.tech/artifact/axe-${variant}.webp`);
    expect(visual.imageHash).toBe(entry.sha256);
    expect(visual.visualManifestHash).toBe(visualManifestHash(manifest));
  });

  it("keeps every metadata text inside the 64-byte ledger limit", () => {
    for (const family of ["axe", "sword", "bow", "staff", "wand"]) {
      const entry = artifactNftMetadata(deriveArtifactAttributes(SEED), artifactImage(SEED, family)!);
      expect(entry.image).toMatch(/^https:\/\/lucianomocchegiani\.tech\/artifact\/[a-z-]+-\d\.webp$/);
      expect(Buffer.byteLength(entry.image)).toBeLessThanOrEqual(64);
    }
  });

  it("falls back to the first variant when the draw asks for one the catalog does not have", () => {
    // Non-weapon families have one illustration so far; variant2d still draws 0..2.
    const visual = artifactImage(SEED, "wings")!;
    expect(visual).not.toBeNull();
    expect(visual.image).toBe("https://lucianomocchegiani.tech/artifact/wings-1.webp");
  });

  it("falls back to the placeholder when no image is passed", () => {
    const entry = artifactNftMetadata(deriveArtifactAttributes(SEED));
    expect(entry.mediaType).toBe("image/svg+xml");
    expect(Array.isArray(entry.image)).toBe(true);
  });
});

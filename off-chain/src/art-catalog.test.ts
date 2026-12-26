import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { describe, expect, it } from "vitest";

import { ART_CATALOG } from "./art-catalog.generated.js";
import { VISUAL_FAMILIES } from "./artifact-visuals.js";

const catalog = JSON.parse(fs.readFileSync("../art-catalog/v1/index.json", "utf8"));

describe("art catalog index", () => {
  it("lists every visual family, so missing art is visible", () => {
    expect(catalog.families.map((f: { id: string }) => f.id)).toEqual([...VISUAL_FAMILIES]);
  });

  it("hashes every illustration and the file still matches", () => {
    for (const family of catalog.families) {
      for (const entry of family.illustration) {
        const bytes = fs.readFileSync(`..\\${entry.path}`);
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
        expect(bytes.length).toBe(entry.bytes);
      }
    }
  });

  // The web bundle cannot read files, so artifact-image.ts imports this generated copy.
  it("generated module matches the index the catalog wrote", () => {
    expect(ART_CATALOG.families).toEqual(catalog.families);
  });
});

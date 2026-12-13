import { describe, expect, it } from "vitest";

import { normalizeYaciCostModels } from "./yaci-provider.js";

describe("Yaci protocol cost models", () => {
  it("orders Yaci's indexed PlutusV3 map and leaves unused languages empty", () => {
    expect(normalizeYaciCostModels({
      cost_models: { PlutusV3: { "001": 1, "000": 541 }, PlutusV1: {}, PlutusV2: {} },
    })).toEqual([[], [], [541, 1]]);
  });

  it("accepts raw PlutusV3 arrays and rejects invalid or incomplete models", () => {
    expect(normalizeYaciCostModels({ cost_models_raw: { PlutusV3: [541, 1] } })).toEqual([[], [], [541, 1]]);
    expect(() => normalizeYaciCostModels({ cost_models: { PlutusV3: { "000": 1, "002": 2 } } })).toThrow(/PlutusV3/);
    expect(() => normalizeYaciCostModels({ cost_models: { PlutusV3: { "000": Number.MAX_SAFE_INTEGER + 1 } } })).toThrow(/PlutusV3/);
  });
});

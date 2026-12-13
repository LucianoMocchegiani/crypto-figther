import { YaciProvider } from "@meshsdk/core";

type CostModelParameters = {
  cost_models_raw?: Record<string, unknown>;
  cost_models?: Record<string, unknown>;
};

export function normalizeYaciCostModels(parameters: CostModelParameters): number[][] {
  const model = (parameters.cost_models_raw ?? parameters.cost_models)?.PlutusV3;
  const entries = Array.isArray(model)
    ? model.map((value, index) => [String(index), value] as const)
    : model && typeof model === "object"
      ? Object.entries(model).sort(([a], [b]) => Number(a) - Number(b))
      : [];
  const values = entries.map(([, value]) => value);
  if (
    values.length === 0 ||
    !values.every(Number.isSafeInteger) ||
    entries.some(([index], position) => Number(index) !== position)
  ) {
    throw new Error("Yaci returned no valid ordered cost model for PlutusV3");
  }
  // shortcut: the app's validators use PlutusV3; use lossless cost-model parsing before adding V1/V2 scripts.
  return [[], [], values as number[]];
}

export class YaciDevnetProvider extends YaciProvider {
  override async fetchCostModels(epoch?: number): Promise<number[][]> {
    const parameters = await this.get(`epochs/${epoch ?? "latest"}/parameters`);
    return normalizeYaciCostModels(parameters as CostModelParameters);
  }
}

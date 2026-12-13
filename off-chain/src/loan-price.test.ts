import { describe, expect, it } from "vitest";
import { fetchKrakenAdaUsd } from "./loan-price.js";

const now = 1_750_000_000_000;
const pairResponse = { error: [], result: { ADAUSD: { altname: "ADAUSD", wsname: "ADA/USD", status: "online" } } };
const tradeResponse = (price: string | number, time: string | number) => ({
  error: [],
  result: { ADAUSD: [[price, "10", time, "b", "l", ""]], last: "1" },
});

function kraken(responses: unknown[]) {
  let index = 0;
  return async (_url: string | URL | Request) => new Response(JSON.stringify(responses[index++]));
}

describe("Kraken ADA/USD testnet price source", () => {
  it("checks pair status and converts the latest price to six-decimal units", async () => {
    await expect(fetchKrakenAdaUsd(
      kraken([pairResponse, tradeResponse("0.4567899", "1749999999.500")]) as typeof fetch,
      now,
    )).resolves.toEqual({ stableUnitsPerAda: 456_789, observedAt: 1_749_999_999_500 });
  });

  it("accepts Kraken's numeric JSON fields", async () => {
    await expect(fetchKrakenAdaUsd(
      kraken([pairResponse, tradeResponse(0.456789, 1_749_999_999.5)]) as typeof fetch,
      now,
    )).resolves.toEqual({ stableUnitsPerAda: 456_789, observedAt: 1_749_999_999_500 });
  });

  it.each(["1749999699.999", "1750000000.001"])("rejects stale or future trades (%s)", async (time) => {
    await expect(fetchKrakenAdaUsd(
      kraken([pairResponse, tradeResponse("0.45", time)]) as typeof fetch,
      now,
    )).rejects.toThrow(/vencida o es futura/);
  });

  it("rejects offline pairs and empty trade responses", async () => {
    await expect(fetchKrakenAdaUsd(kraken([
      { ...pairResponse, result: { ADAUSD: { ...pairResponse.result.ADAUSD, status: "cancel_only" } } },
    ]) as typeof fetch, now)).rejects.toThrow(/no está disponible/);
    await expect(fetchKrakenAdaUsd(kraken([
      pairResponse,
      { error: [], result: { ADAUSD: [], last: "1" } },
    ]) as typeof fetch, now)).rejects.toThrow(/no devolvió operaciones/);
  });
});

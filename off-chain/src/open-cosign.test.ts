import { describe, expect, it } from "vitest";

import { serializeData } from "@meshsdk/core";
import { isReusablePrice, parseOpenCosignRequest } from "./open-cosign.js";
import { encodeLoanPrice } from "./lending.js";

const borrower = "addr_test1qp9c7g4l4vz0d5k5p4k4u7u9k4w3v7g7q2v9j2q3k4w5e6r7t8y9u0i1o2p3a4s5d6f7g8h9j0k";
const utxo = { input: { txHash: "a".repeat(64), outputIndex: 0 }, output: { address: borrower, amount: [{ unit: "lovelace", quantity: "5000000" }] } };
const body = {
  offerRef: `${"a".repeat(64)}#0`,
  collateral: "1500000000",
  borrowerAddress: borrower,
  utxos: [utxo],
};

describe("price reuse", () => {
  const now = 1_800_000_000_000;
  const priceUtxo = (observedAt: number) => ({
    ...utxo,
    output: { ...utxo.output, plutusData: serializeData(encodeLoanPrice({ stableUnitsPerAda: 456_789n, observedAt })) },
  });

  it("reuses a price with a full validity window and skips an ageing or missing one", () => {
    expect(isReusablePrice(priceUtxo(now - 60_000) as never, now)).toBe(true);
    expect(isReusablePrice(priceUtxo(now - 250_000) as never, now)).toBe(false);
    expect(isReusablePrice(utxo as never, now)).toBe(false);
    expect(isReusablePrice({ ...utxo, output: { ...utxo.output, plutusData: "00" } } as never, now)).toBe(false);
  });
});

describe("open co-sign request parsing", () => {
  it("accepts a well-formed request", () => {
    expect(parseOpenCosignRequest(body)).toEqual(body);
  });

  it("rejects malformed references, addresses and amounts", () => {
    expect(parseOpenCosignRequest({ ...body, offerRef: "bad" })).toBeNull();
    expect(parseOpenCosignRequest({ ...body, collateral: "0" })).toBeNull();
    expect(parseOpenCosignRequest({ ...body, collateral: "-1" })).toBeNull();
    expect(parseOpenCosignRequest({ ...body, borrowerAddress: "addr1xyz" })).toBeNull();
    expect(parseOpenCosignRequest({ ...body, utxos: [] })).toBeNull();
    expect(parseOpenCosignRequest({ ...body, utxos: "nope" })).toBeNull();
    expect(parseOpenCosignRequest(null)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";

import { parseOpenCosignRequest } from "./open-cosign.js";

const borrower = "addr_test1qp9c7g4l4vz0d5k5p4k4u7u9k4w3v7g7q2v9j2q3k4w5e6r7t8y9u0i1o2p3a4s5d6f7g8h9j0k";
const utxo = { input: { txHash: "a".repeat(64), outputIndex: 0 }, output: { address: borrower, amount: [{ unit: "lovelace", quantity: "5000000" }] } };
const body = {
  offerRef: `${"a".repeat(64)}#0`,
  collateral: "1500000000",
  borrowerAddress: borrower,
  utxos: [utxo],
};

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

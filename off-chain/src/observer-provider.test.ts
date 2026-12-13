import { describe, expect, it } from "vitest";
import { observerConnection, settlementConnection } from "./observer-provider.js";

describe("observer chain configuration", () => {
  it("supports local Yaci for development and Preprod for settlement", () => {
    expect(settlementConnection({ INDEXER_URL: "http://yaci:8080/api/v1" }).kind).toBe("yaci");
    expect(settlementConnection({ CARDANO_NETWORK: "preprod", DEMETER_API_KEY: "test-key" }).kind).toBe("blockfrost");
  });

  it("requires a Demeter key for Preprod and rejects other public networks", () => {
    expect(() => observerConnection({ CARDANO_NETWORK: "preprod" })).toThrow(/DEMETER_API_KEY/);
    expect(() => observerConnection({ CARDANO_NETWORK: "mainnet", DEMETER_API_KEY: "key" })).toThrow(/Preprod/);
  });

  it("rejects remote indexers instead of forwarding arbitrary hosts", () => {
    expect(() => observerConnection({ INDEXER_URL: "https://attacker.example" })).toThrow(/local Yaci/);
  });
});

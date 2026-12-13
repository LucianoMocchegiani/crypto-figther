import { pubKeyAddress, serializeAddressObj, serializeData, mConStr0 } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { decodeLoanDatum, decodeLoanPrice, encodeLoanDatum, LendingContract, liquidationAmounts, type LoanDatum } from "./lending.js";
import { settingsRefFor } from "./settings.js";

const lender = serializeAddressObj(pubKeyAddress("1".repeat(56)), 0);
const borrower = serializeAddressObj(pubKeyAddress("2".repeat(56)), 0);

describe("P2P lending datum and liquidation builders", () => {
  it("parameterizes the lending validator from the bundled blueprint and Settings reference", () => {
    const settings = settingsRefFor({ seedUtxo: { txHash: "0".repeat(64), outputIndex: 0 }, authKeyHash: "3".repeat(56), applyDelay: 0 }, 0);
    const make = (settingsRef = settings) => new LendingContract({
      provider: undefined as never,
      network: "preview",
      wallet: undefined as never,
      stablePolicy: "a".repeat(56),
      stableTokenName: "0014df10745553444d",
      oraclePublisher: borrower,
      settings: settingsRef,
    });
    expect(make().address).toMatch(/^addr_test1/);
    expect(make(settingsRefFor({ seedUtxo: { txHash: "0".repeat(64), outputIndex: 1 }, authKeyHash: "3".repeat(56), applyDelay: 0 }, 0)).address).not.toBe(make().address);
  });

  it.each<LoanDatum>([
    { kind: "offer", lender, principal: 500_000_000n, repayment: 525_000_000n, dueAt: 2_000_000 },
    { kind: "active", lender, borrower, debt: 525_000_000n, collateral: 1_400_000_000n, dueAt: 2_000_000 },
  ])("round-trips $kind datum using the Aiken constructor layout", (datum) => {
    expect(decodeLoanDatum(serializeData(encodeLoanDatum(datum)))).toEqual(datum);
  });

  it("decodes the inline price datum and computes validator-matching liquidation amounts", () => {
    expect(decodeLoanPrice(serializeData(mConStr0([1_000_000n, 1_000_000])))).toEqual({ stableUnitsPerAda: 1_000_000n, observedAt: 1_000_000 });
    expect(liquidationAmounts(700_000_000n, 1_000_000_000n, 1_000_000n, false)).toEqual({ paid: 350_000_000n, adaReward: 385_000_000n });
    expect(liquidationAmounts(800_000_000n, 1_000_000_000n, 1_000_000n, true)).toEqual({ paid: 800_000_000n, adaReward: 880_000_000n });
  });

  it("rejects malformed loan data and impossible liquidation amounts", () => {
    expect(() => decodeLoanDatum(serializeData(mConStr0([])))).toThrow(/datum de préstamo/);
    expect(() => liquidationAmounts(1n, 1n, 1n, true)).toThrow(/colateral/);
  });
});

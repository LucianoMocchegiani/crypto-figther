import { pubKeyAddress, serializeAddressObj, serializeData, mConStr0, deserializeDatum, deserializeAddress, applyParamsToScript, resolveScriptHash, networkConfig } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { closeLoanRedeemer, decodeLoanDatum, decodeLoanPrice, decodeArtifactRequest, deriveLoanId, deriveRewardTokenName, encodeLoanDatum, encodeLoanPrice, encodeArtifactRequestDatum, LendingContract, liquidationAmounts, type LoanDatum, type ArtifactRequestDatum } from "./lending.js";
import { bundledBlueprint, findValidator } from "./contract.js";
import { settingsRefFor } from "./settings.js";

const lender = serializeAddressObj(pubKeyAddress("1".repeat(56)), 0);
const borrower = serializeAddressObj(pubKeyAddress("2".repeat(56)), 0);

describe("P2P lending datum and liquidation builders", () => {
  it("parameterizes the lending validator from the bundled blueprint and Settings reference", () => {
    const settings = settingsRefFor({ seedUtxo: { txHash: "0".repeat(64), outputIndex: 0 }, authKeyHash: "3".repeat(56), applyDelay: 0 }, 0);
    const make = (settingsRef = settings, artifactOraclePublicKey?: string) => new LendingContract({
      provider: undefined as never,
      network: "preview",
      wallet: undefined as never,
      stablePolicy: "a".repeat(56),
      stableTokenName: "0014df10745553444d",
      oraclePublisher: borrower,
      protocolTreasury: borrower,
      settings: settingsRef,
      artifactOraclePublicKey,
    });
    expect(make().address).toMatch(/^addr_test1/);
    expect(() => make().artifactNftPolicyId).toThrow(/artifactOraclePublicKey/);
    expect(() => make(settings, "z".repeat(64))).toThrow(/32 bytes/);
    expect(make(settings, "d".repeat(64)).artifactRequestAddress).toMatch(/^addr_test1/);
    expect(make(settings, "d".repeat(64)).artifactNftPolicyId).toMatch(/^[0-9a-f]{56}$/);
    expect(make(settingsRefFor({ seedUtxo: { txHash: "0".repeat(64), outputIndex: 1 }, authKeyHash: "3".repeat(56), applyDelay: 0 }, 0)).address).not.toBe(make().address);
  });

  it.each<LoanDatum>([
    { kind: "offer", lender, principal: 500_000_000n, repayment: 525_000_000n, dueAt: 2_000_000 },
    { kind: "active", lender, borrower, loanId: "f".repeat(64), rewardPolicy: "e".repeat(56), debt: 525_000_000n, collateral: 1_400_000_000n, dueAt: 2_000_000 },
  ])("round-trips $kind datum using the Aiken constructor layout", (datum) => {
    expect(decodeLoanDatum(serializeData(encodeLoanDatum(datum)))).toEqual(datum);
  });

  it("round-trips the fixed beneficiary and configured request policy in the artifact datum", () => {
    const request: ArtifactRequestDatum = {
      requestId: "a".repeat(64),
      beneficiary: borrower,
      rewardPolicy: "b".repeat(56),
      requestPolicy: "c".repeat(56),
      oracleKey: "d".repeat(64),
      networkId: 0,
      targetSlot: 1_234_567n,
      targetTime: 2_000_000,
      reportDeadline: 3_800_000,
    };
    expect(decodeArtifactRequest(serializeData(encodeArtifactRequestDatum(request)), 0)).toEqual(request);
    expect(() => encodeArtifactRequestDatum({ ...request, reportDeadline: 0 })).toThrow(/solicitud de artefacto/);
    expect(() => encodeArtifactRequestDatum({ ...request, targetTime: Number.MAX_SAFE_INTEGER, reportDeadline: Number.MAX_SAFE_INTEGER })).toThrow(/solicitud de artefacto/);
    expect(() => decodeArtifactRequest(serializeData(encodeArtifactRequestDatum(request)), 1)).toThrow(/otra red/);
  });

  it("matches the shared on-chain loan and reward token-name vector", () => {
    const loanId = deriveLoanId("66".repeat(32), 7);
    expect(loanId).toBe("c4b72a2e0b8b106d98d13ee12d28bdb82c36758f1308d03ded78bfa0e32e937d");
    expect(deriveRewardTokenName(loanId, "borrower")).toBe("64d96d83f6b23467944cc67bb4723a9b5941d0b00efe6b0fcdee29b326f6cec5");
    expect(deriveRewardTokenName(loanId, "lender")).toBe("ad5fc52090684c6a6a13ac9bbd39bfc7aa21f3b743e96381cb0e8e3057ddca96");
  });

  it("encodes CloseLoan flags as Aiken Bool (True = Constr 1 []) matching loan_reward_policy", () => {
    const json = deserializeDatum(serializeData(closeLoanRedeemer("a".repeat(64), true, false)));
    expect(json.constructor).toBe(1n);
    expect(json.fields[0].bytes).toBe("a".repeat(64));
    expect(json.fields[1].constructor).toBe(1n);
    expect(json.fields[2].constructor).toBe(0n);
  });

  it("parameters the artifact request policy with the request validator's real script hash", () => {
    const settings = settingsRefFor({ seedUtxo: { txHash: "0".repeat(64), outputIndex: 0 }, authKeyHash: "3".repeat(56), applyDelay: 0 }, 0);
    const contract = new LendingContract({
      provider: undefined as never,
      network: "preview",
      wallet: undefined as never,
      stablePolicy: "a".repeat(56),
      stableTokenName: "0014df10745553444d",
      oraclePublisher: borrower,
      protocolTreasury: borrower,
      settings,
      artifactOraclePublicKey: "d".repeat(64),
    });
    const requestHash = deserializeAddress(contract.artifactRequestAddress).scriptHash;
    const expected = resolveScriptHash(
      applyParamsToScript(findValidator(bundledBlueprint!, "artifact_request_policy.mint"), [
        contract.rewardPolicyId,
        requestHash,
        "d".repeat(64),
        networkConfig("preview").networkId,
      ]),
      "V3",
    );
    expect(contract.artifactNftPolicyId).toBe(expected);
  });

  it("rejects malformed loan references and IDs", () => {
    expect(() => deriveLoanId("bad", 0)).toThrow(/referencia de la oferta/);
    expect(() => deriveLoanId("a".repeat(64), -1)).toThrow(/referencia de la oferta/);
    expect(() => deriveRewardTokenName("bad", "borrower")).toThrow(/loan ID/);
  });

  it("decodes the inline price datum and computes validator-matching liquidation amounts", () => {
    expect(decodeLoanPrice(serializeData(mConStr0([1_000_000n, 1_000_000])))).toEqual({ stableUnitsPerAda: 1_000_000n, observedAt: 1_000_000 });
    expect(decodeLoanPrice(serializeData(encodeLoanPrice({ stableUnitsPerAda: 1_000_000n, observedAt: 1_000_000 })))).toEqual({ stableUnitsPerAda: 1_000_000n, observedAt: 1_000_000 });
    expect(() => encodeLoanPrice({ stableUnitsPerAda: 0n, observedAt: 1_000_000 })).toThrow(/precio del préstamo/);
    expect(liquidationAmounts(700_000_000n, 1_000_000_000n, 1_000_000n, false)).toEqual({ paid: 350_000_000n, adaReward: 385_000_000n });
    expect(liquidationAmounts(800_000_000n, 1_000_000_000n, 1_000_000n, true)).toEqual({ paid: 800_000_000n, adaReward: 880_000_000n });
  });

  it("rejects malformed loan data and impossible liquidation amounts", () => {
    expect(() => decodeLoanDatum(serializeData(mConStr0([])))).toThrow(/datum de préstamo/);
    expect(() => liquidationAmounts(1n, 1n, 1n, true)).toThrow(/colateral/);
  });
});

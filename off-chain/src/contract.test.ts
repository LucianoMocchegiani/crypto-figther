import { BlockfrostProvider, deserializeDatum, pubKeyAddress, serializeAddressObj, serializeData, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  bundledBlueprint,
  getBundledValidators,
  GiftCardContract,
  hasBundledBlueprint,
  type SettingsRef,
} from "./contract.js";
import { settingsRefFor } from "./settings.js";
import { decodeMatchDatum, matchDatumData, MatchEscrow } from "./match-escrow.js";

// The blueprint is bundled before tests run (the npm "pretest" hook calls
// scripts/bundle-blueprint.mjs), so these run only once the on-chain component
// has been built. They need no wallet or network — script parameterisation and
// address derivation are pure.
const bundled = hasBundledBlueprint();
const escrowBundled = bundledBlueprint?.validators.some(({ title, parameters }) => title.endsWith(".match_escrow.spend") && Array.isArray(parameters) && parameters.length === 1) ?? false;

// A throwaway seed UTxO — script derivation is pure, so any well-formed
// reference works for an offline test.
const SEED_UTXO = {
  txHash: "0000000000000000000000000000000000000000000000000000000000000000",
  outputIndex: 0,
};

function settingsRef(outputIndex: number): SettingsRef {
  return settingsRefFor(
    {
      seedUtxo: { ...SEED_UTXO, outputIndex },
      authKeyHash: "00000000000000000000000000000000000000000000000000000000",
      applyDelay: 0,
    },
    0,
  );
}

function offlineContract(settings: SettingsRef): GiftCardContract {
  return new GiftCardContract({
    // Pure derivation does not touch these; cast for the offline test.
    provider: undefined as never,
    wallet: undefined as never,
    network: "preview",
    settings,
  });
}

describe("GiftCard off-chain", () => {
  it.runIf(bundled)("bundles both validators from the blueprint", () => {
    const { giftCard, redeem } = getBundledValidators();
    expect(giftCard.length).toBeGreaterThan(0);
    expect(redeem.length).toBeGreaterThan(0);
  });

  it.runIf(bundled)(
    "derives a policy id and redeem address from the bundled blueprint",
    () => {
      const scripts = offlineContract(settingsRef(0)).getScripts("hello world", SEED_UTXO);

      // Policy id is a 28-byte blake2b-224 hash → 56 hex chars.
      expect(scripts.policyId).toMatch(/^[0-9a-f]{56}$/);
      // Preview/preprod script addresses are bech32 with the `addr_test` HRP.
      expect(scripts.redeemAddress.startsWith("addr_test")).toBe(true);
      // The asset unit is policy id + hex token name ("hello world").
      expect(scripts.unit).toBe(scripts.policyId + "68656c6c6f20776f726c64");
    },
  );

  it.runIf(bundled)("binds the redeem address to the Settings instance", () => {
    const a = offlineContract(settingsRef(0)).getScripts("hello world", SEED_UTXO);
    const b = offlineContract(settingsRef(1)).getScripts("hello world", SEED_UTXO);
    // Same mint policy, different redeem script: the settings are a parameter.
    expect(b.policyId).toBe(a.policyId);
    expect(b.redeemAddress).not.toBe(a.redeemAddress);
  });
});

const escrowFor = (url: string) => new MatchEscrow({
  provider: new YaciProvider(url),
  network: "preview",
  wallet: undefined as never,
  settlementKeyHash: "3".repeat(56),
});

it.runIf(escrowBundled)("allows the configured Preprod provider and local Yaci", () => {
  expect(() => escrowFor("https://yaci.lucianomocchegiani.tech/api/v1/")).not.toThrow();
  expect(() => escrowFor("http://localhost:18080/api/v1/")).not.toThrow();
  expect(() => new MatchEscrow({ provider: new BlockfrostProvider("https://test.cardano-preprod.blockfrost-m1.demeter.run/api/v0"), network: "preprod", wallet: undefined as never, settlementKeyHash: "3".repeat(56) })).not.toThrow();
});

it.runIf(escrowBundled)("rejects Blockfrost providers outside Preprod", () => {
  expect(() => new MatchEscrow({ provider: new BlockfrostProvider("https://test.cardano-mainnet.blockfrost-m1.demeter.run/api/v0"), network: "mainnet", wallet: undefined as never, settlementKeyHash: "3".repeat(56) })).toThrow("El escrow de partidas solo funciona en Preprod o Yaci local.");
});

it.each(["https://other.example/api/v1/", "http://yaci.lucianomocchegiani.tech/api/v1/"])("rejects unapproved Yaci endpoint %s", (url) => {
  expect(() => escrowFor(url)).toThrow("Se rechazó una conexión que no apunta a Yaci local.");
});

it("round-trips MatchDatum in the validator's seat encoding", () => {
  const datum = {
    matchId: "a".repeat(64),
    player0: serializeAddressObj(pubKeyAddress("0".repeat(56)), 0),
    player1: serializeAddressObj(pubKeyAddress("1".repeat(56)), 0),
    treasury: serializeAddressObj(pubKeyAddress("2".repeat(56)), 0),
    reserveOwner: 0 as const,
    deposited0: true,
    deposited1: true,
    fundingDeadline: 1_000_000,
    judgingStart: 1_360_000,
    judgingDeadline: 1_960_000,
  };
  const encoded = serializeData(matchDatumData(datum));
  expect(decodeMatchDatum(encoded)).toEqual(datum);
  const data = deserializeDatum<{ fields: { constructor: number }[] }>(encoded);
  expect(data.fields).toHaveLength(10);
  expect(data.fields[5].constructor).toBe(1n);
  expect(data.fields[6].constructor).toBe(1n);
  expect(() => matchDatumData({ ...datum, player1: datum.player0 })).toThrow(/distintas/);
  expect(() => matchDatumData({ ...datum, matchId: "bad" })).toThrow(/matchId válido/);
});

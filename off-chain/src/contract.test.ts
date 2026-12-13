import { BlockfrostProvider, deserializeDatum, pubKeyAddress, serializeAddressObj, serializeData, YaciProvider } from "@meshsdk/core";
import { expect, it } from "vitest";

import { bundledBlueprint } from "./contract.js";
import { decodeMatchDatum, matchDatumData, MatchEscrow } from "./match-escrow.js";

const escrowBundled = bundledBlueprint?.validators.some(({ title, parameters }) => title.endsWith(".match_escrow.spend") && Array.isArray(parameters) && parameters.length === 1) ?? false;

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

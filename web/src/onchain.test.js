import assert from "node:assert/strict";
import test from "node:test";
import { pubKeyAddress, serializeAddressObj, serializeData } from "@meshsdk/core";
import { encodeLoanDatum } from "crypto-fighter-off-chain/lending";
import { activeLoanOffers, assertWalletUtxosOnChain, hasSharedWalletUtxo, matchClaimOutcome, publishResultDeclaration, resultClaimMessage, resultDeclarationMetadata, signResultClaim, submitMatchClaim, RESULT_METADATA_LABEL } from "./onchain.js";

const match = { done: true, matchId: "a".repeat(64), result: { winner: 1 } };
const proof = { key: "ab".repeat(40), signature: "cd".repeat(180) };

test("lists only unexpired offer datums at the configured Preprod script address", () => {
  const scriptAddress = serializeAddressObj(pubKeyAddress("2".repeat(56)), 0);
  const lender = serializeAddressObj(pubKeyAddress("1".repeat(56)), 0);
  const stableUnit = "a".repeat(56) + "01";
  const makeUtxo = (datum, address = scriptAddress, quantity = "50000000") => ({ input: { txHash: "a".repeat(64), outputIndex: 0 }, output: { address, amount: [{ unit: stableUnit, quantity }], plutusData: serializeData(encodeLoanDatum(datum)) } });
  const offers = activeLoanOffers([
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 1_000 }),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }, `${scriptAddress}x`),
    makeUtxo({ kind: "offer", lender, principal: 50_000_000n, repayment: 52_500_000n, dueAt: 5_000 }, scriptAddress, "49999999"),
  ], scriptAddress, stableUnit, 1_000);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].principal, 50_000_000n);
});

test("maps finalized combat results to escrow claims", () => {
  assert.deepEqual(matchClaimOutcome(match), { type: "winner", seat: 1 });
  assert.deepEqual(matchClaimOutcome({ ...match, result: { winner: null } }), { type: "draw" });
  assert.throws(() => matchClaimOutcome({ ...match, done: false }), /identificador final válido/);
});

test("signs and formats a wallet-bound result claim within Cardano metadata limits", async () => {
  assert.equal(resultClaimMessage(match, 0), `crypto-fighter/claim/v1|${match.matchId}|player-0|winner-1`);
  let signed;
  const wallet = { walletInstance: {
    async getChangeAddress() { return "00"; },
    async signData(address, payload) { signed = { address, payload }; return proof; },
  } };
  assert.equal(await signResultClaim(wallet, match, 0), proof);
  assert.equal(signed.address, "00");
  assert.equal(signed.payload, Buffer.from(resultClaimMessage(match, 0), "utf8").toString("hex"));

  const metadata = resultDeclarationMetadata(match, 0, proof);
  assert.equal(metadata[0], "crypto-fighter/v2");
  assert.deepEqual(metadata.slice(1, 5), [match.matchId, "player-0", "winner-1", "key"]);
  const signatureMarker = metadata.indexOf("signature");
  assert.equal(metadata.slice(5, signatureMarker).join(""), proof.key);
  assert.equal(metadata.slice(signatureMarker + 1).join(""), proof.signature);
  assert.ok(metadata.every((field) => new TextEncoder().encode(field).length <= 64));
  assert.equal(RESULT_METADATA_LABEL, 674);
});

test("rejects unfinished or malformed matches, seats, results, and signatures", () => {
  assert.throws(() => resultClaimMessage({ ...match, done: false }, 0), /identificador final válido/);
  assert.throws(() => resultDeclarationMetadata({ ...match, matchId: "bad" }, 0, proof), /identificador final válido/);
  assert.throws(() => resultDeclarationMetadata(match, 2, proof), /puesto del jugador/);
  assert.throws(() => resultDeclarationMetadata({ ...match, result: { winner: 2 } }, 0, proof), /resultado de la partida/);
  assert.throws(() => resultDeclarationMetadata(match, 0, {}), /prueba CIP-30 válida/);
});

test("blocks mainnet wallet IDs before contacting Preprod or signing", async () => {
  const mainnetWallet = { getNetworkId: async () => 1 };
  await assert.rejects(publishResultDeclaration(mainnetWallet, match, 0, proof), /wallet testnet conectada a Cardano Preprod/);
  await assert.rejects(submitMatchClaim(mainnetWallet, match, 0), /wallet testnet conectada a Cardano Preprod/);
});

test("distinguishes missing wallet funds, missing indexed funds, and a chain mismatch", () => {
  const walletUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  const chainUtxos = [{ input: { txHash: "abc", outputIndex: 0 } }];
  assert.equal(hasSharedWalletUtxo(walletUtxos, chainUtxos), true);
  assert.throws(() => assertWalletUtxosOnChain([], chainUtxos), /wallet conectada no tiene UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, []), /Preprod no encuentra UTxOs/);
  assert.throws(() => assertWalletUtxosOnChain(walletUtxos, [{ input: { txHash: "other", outputIndex: 0 } }]), /UTxOs distintos/);
});

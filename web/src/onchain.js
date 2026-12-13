import { decodeLoanDatum } from "crypto-fighter-off-chain/lending";
import { signMessage } from "./wallet.js";

export const RESULT_METADATA_LABEL = 674;
const CONFIG = import.meta.env ?? {};
const CARDANO_API_URL = "/cardano-api/";
const cardanoApiUrl = () => new URL(CARDANO_API_URL, window.location.origin).toString();

export function activeLoanOffers(utxos, scriptAddress, stableUnit, now) {
  return utxos.flatMap((utxo) => {
    if (utxo?.output?.address !== scriptAddress || !utxo.output.plutusData) return [];
    try {
      const datum = decodeLoanDatum(utxo.output.plutusData);
      const funded = utxo.output.amount?.some(({ unit, quantity }) => unit === stableUnit && /^(0|[1-9]\d*)$/.test(String(quantity)) && BigInt(quantity) >= datum.principal);
      return datum.kind === "offer" && datum.dueAt > now && funded ? [{ utxo, ...datum }] : [];
    } catch { return []; }
  });
}

export async function fetchPreprodLoanOffers() {
  const address = CONFIG.VITE_LENDING_SCRIPT_ADDRESS;
  const stableUnit = CONFIG.VITE_LENDING_STABLE_UNIT;
  if (!/^addr_test1[0-9a-z]+$/.test(address ?? "") || !/^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/i.test(stableUnit ?? "")) throw new Error("Faltan VITE_LENDING_SCRIPT_ADDRESS y VITE_LENDING_STABLE_UNIT para mostrar ofertas de Preprod.");
  const { BlockfrostProvider } = await import("@meshsdk/core");
  const provider = new BlockfrostProvider(cardanoApiUrl());
  const [block, utxos] = await Promise.all([provider.get("blocks/latest"), provider.fetchAddressUTxOs(address)]);
  const now = Number(block.time) * 1000;
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error("Preprod no devolvió una hora de cadena válida.");
  return activeLoanOffers(utxos, address, stableUnit, now);
}

function resultClaim(match) {
  if (!match?.done || !/^[0-9a-f]{64}$/.test(match.matchId ?? "")) throw new Error("La partida no tiene un identificador final válido.");
  const winner = match.result?.winner;
  if (winner !== null && winner !== 0 && winner !== 1) throw new Error("El resultado de la partida no es válido.");
  return winner === null ? "draw" : `winner-${winner}`;
}

export function resultClaimMessage(match, playerId) {
  const result = resultClaim(match);
  if (playerId !== 0 && playerId !== 1) throw new Error("El puesto del jugador no es válido.");
  return `crypto-fighter/claim/v1|${match.matchId}|player-${playerId}|${result}`;
}

export function signResultClaim(wallet, match, playerId) {
  return signMessage(wallet, resultClaimMessage(match, playerId));
}

export function matchClaimOutcome(match) {
  return resultClaim(match) === "draw" ? { type: "draw" } : { type: "winner", seat: match.result.winner };
}

async function matchEscrowForWallet(wallet) {
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta prueba requiere una wallet testnet conectada a Cardano Preprod.");
  const [{ MatchEscrowClaims, PLATFORM_TREASURY }, { BlockfrostProvider }] = await Promise.all([
    import("crypto-fighter-off-chain/escrow"),
    import("@meshsdk/core"),
  ]);
  const provider = new BlockfrostProvider(cardanoApiUrl());
  const address = await wallet.getChangeAddress();
  assertWalletUtxosOnChain(await wallet.getUtxos(), await provider.fetchAddressUTxOs(address));
  const treasury = CONFIG.VITE_PLATFORM_TREASURY || PLATFORM_TREASURY;
  const escrow = new MatchEscrowClaims({ provider, network: "preprod", wallet, treasury });
  return { provider, escrow };
}

export async function matchFundingStatus(wallet, matchId) {
  const { escrow } = await matchEscrowForWallet(wallet);
  const found = await escrow.findMatch(matchId);
  if (!found) return null;
  const lovelace = found.utxo.output.amount.find(({ unit }) => unit === "lovelace")?.quantity ?? "0";
  return { ...found.datum, lovelace };
}

export async function submitMatchFunding(wallet, match, playerId) {
  const { escrow } = await matchEscrowForWallet(wallet);
  const found = await escrow.findMatch(match.matchId);
  let transaction;
  if (!found) {
    if (!match.walletAddresses?.every(Boolean)) throw new Error("Faltan las direcciones autenticadas de ambos puestos.");
    transaction = await escrow.initialize({
      matchId: match.matchId,
      player0: match.walletAddresses[0],
      player1: match.walletAddresses[1],
      treasury: escrow.treasury,
      seat: playerId,
      fundingDeadline: match.deadline,
    });
  } else {
    const terms = {
      player0: found.datum.player0,
      player1: found.datum.player1,
      treasury: found.datum.treasury,
      fundingDeadline: found.datum.fundingDeadline,
    };
    transaction = await escrow.deposit(match.matchId, playerId, terms);
  }
  await transaction.sign();
  return transaction.submit();
}

export async function refundMatchFunding(wallet, matchId) {
  const { escrow } = await matchEscrowForWallet(wallet);
  const transaction = await escrow.refundFunding(matchId);
  await transaction.sign();
  return transaction.submit();
}

export async function settleMatch(wallet, matchId) {
  const { escrow } = await matchEscrowForWallet(wallet);
  const transaction = await escrow.settle(matchId);
  await transaction.sign();
  return transaction.submit();
}

export async function submitMatchClaim(wallet, match, playerId) {
  const { provider, escrow } = await matchEscrowForWallet(wallet);
  const { chainTime } = await import("crypto-fighter-off-chain/escrow");
  const found = await escrow.findMatch(match.matchId);
  if (!found) throw new Error("No existe un escrow financiado para esta partida en Cardano Preprod.");
  const claim = playerId === 0 ? found.datum.claim0 : found.datum.claim1;
  if (claim !== null) throw new Error("Este puesto ya registró su claim.");
  const now = await chainTime(provider);
  if (now <= found.datum.judgingStart || now >= found.datum.judgingDeadline) throw new Error("El período para registrar claims no está abierto.");
  const transaction = await escrow.claim(match.matchId, playerId, matchClaimOutcome(match));
  await transaction.sign();
  return transaction.submit();
}

export function resultDeclarationMetadata(match, playerId, proof) {
  const result = resultClaim(match);
  if (playerId !== 0 && playerId !== 1) throw new Error("El puesto del jugador no es válido.");
  if (!/^(?:[0-9a-f]{2})+$/i.test(proof?.key ?? "") || !/^(?:[0-9a-f]{2})+$/i.test(proof?.signature ?? "")) throw new Error("Falta una prueba CIP-30 válida para esta declaración.");
  const chunks = (hex) => hex.match(/.{1,64}/g);
  return ["crypto-fighter/v2", match.matchId, `player-${playerId}`, result, "key", ...chunks(proof.key), "signature", ...chunks(proof.signature)];
}

export function hasSharedWalletUtxo(walletUtxos, chainUtxos) {
  return walletUtxos.some(({ input }) => chainUtxos.some((utxo) => utxo.input.txHash === input.txHash && utxo.input.outputIndex === input.outputIndex));
}

export function assertWalletUtxosOnChain(walletUtxos, chainUtxos) {
  if (!walletUtxos.length) throw new Error("La wallet conectada no tiene UTxOs disponibles. Financiá esta wallet con ADA de prueba en Preprod y volvé a intentar.");
  if (!chainUtxos.length) throw new Error("Preprod no encuentra UTxOs para la dirección de esta wallet. Verificá sus fondos en la misma red de prueba.");
  if (!hasSharedWalletUtxo(walletUtxos, chainUtxos)) throw new Error("La wallet y Preprod muestran UTxOs distintos; no se pudo confirmar que estén conectadas a la misma red.");
}

export async function publishResultDeclaration(wallet, match, playerId, proof) {
  const metadata = resultDeclarationMetadata(match, playerId, proof);
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta prueba requiere una wallet testnet conectada a Cardano Preprod.");
  const { Transaction, BlockfrostProvider } = await import("@meshsdk/core");
  const provider = new BlockfrostProvider(cardanoApiUrl());
  const address = await wallet.getChangeAddress();
  const walletUtxos = await wallet.getUtxos();
  const chainUtxos = await provider.fetchAddressUTxOs(address);
  assertWalletUtxosOnChain(walletUtxos, chainUtxos);
  const transaction = new Transaction({ initiator: wallet, fetcher: provider, submitter: provider, network: "preprod" })
    .setMetadata(RESULT_METADATA_LABEL, metadata);
  const unsignedTx = await transaction.build();
  return provider.submitTx(await wallet.signTx(unsignedTx));
}

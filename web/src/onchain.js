import { signMessage } from "./wallet.js";

export const RESULT_METADATA_LABEL = 674;
const CONFIG = import.meta.env ?? {};
const SETTLEMENT_KEY_HASH = CONFIG.VITE_SETTLEMENT_KEY_HASH || "";
export function chainConfig(config = CONFIG) {
  const localYaci = config.VITE_CARDANO_NETWORK === "local";
  return { localYaci, apiUrl: config.VITE_CARDANO_API_URL || (localYaci ? "/yaci-api/" : "/cardano-api/") };
}
const CHAIN = chainConfig();
export const chainLabel = CHAIN.localYaci ? "Yaci local" : "Preprod";
const cardanoApiUrl = () => new URL(CHAIN.apiUrl, window.location.origin).toString();
const preprodApiUrl = () => new URL("/cardano-api/", window.location.origin).toString();

export async function activeLoanOffers(utxos, scriptAddress, stableUnit, now) {
  const { decodeLoanDatum } = await import("crypto-fighter-off-chain/lending");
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
  const provider = new BlockfrostProvider(preprodApiUrl());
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
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta operación solo admite wallets en una red testnet.");
  const [{ MatchEscrow, PLATFORM_TREASURY, resolveYaciNetwork, YaciDevnetProvider }, { BlockfrostProvider }] = await Promise.all([
    import("crypto-fighter-off-chain/escrow"),
    import("@meshsdk/core"),
  ]);
  const provider = CHAIN.localYaci ? new YaciDevnetProvider(cardanoApiUrl()) : new BlockfrostProvider(cardanoApiUrl());
  const network = CHAIN.localYaci ? await resolveYaciNetwork(provider) : "preprod";
  const address = await wallet.getChangeAddress();
  assertWalletUtxosOnChain(await wallet.getUtxos(), await provider.fetchAddressUTxOs(address));
  const treasury = CONFIG.VITE_PLATFORM_TREASURY || PLATFORM_TREASURY;
  if (!/^[0-9a-f]{56}$/i.test(SETTLEMENT_KEY_HASH)) throw new Error("Falta configurar la clave pública del servidor settlement.");
  const escrow = new MatchEscrow({ provider, network, wallet, treasury, settlementKeyHash: SETTLEMENT_KEY_HASH });
  return { escrow };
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

export async function refundMatchAfterTimeout(wallet, matchId) {
  const { escrow } = await matchEscrowForWallet(wallet);
  const transaction = await escrow.refundAfterTimeout(matchId);
  await transaction.sign();
  return transaction.submit();
}

export function hasSharedWalletUtxo(walletUtxos, chainUtxos) {
  return walletUtxos.some(({ input }) => chainUtxos.some((utxo) => utxo.input.txHash === input.txHash && utxo.input.outputIndex === input.outputIndex));
}

export function assertWalletUtxosOnChain(walletUtxos, chainUtxos, network = chainLabel) {
  if (!walletUtxos.length) throw new Error(`La wallet conectada no tiene UTxOs disponibles. Financiá esta wallet con ADA de prueba en ${network} y volvé a intentar.`);
  if (!chainUtxos.length) throw new Error(`${network} no encuentra UTxOs para la dirección de esta wallet. Verificá sus fondos en la misma red de prueba.`);
  if (!hasSharedWalletUtxo(walletUtxos, chainUtxos)) throw new Error(`La wallet y ${network} muestran UTxOs distintos; no se pudo confirmar que estén conectadas a la misma red.`);
}

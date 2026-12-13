const CONFIG = import.meta.env ?? {};
const YACI_INDEXER_URL = CONFIG.VITE_YACI_INDEXER_URL || "http://localhost:18080/api/v1/";
const SETTLEMENT_KEY_HASH = CONFIG.VITE_SETTLEMENT_KEY_HASH || "";

async function matchEscrowForWallet(wallet) {
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta prueba solo permite wallets en una red testnet.");
  const { MatchEscrow, PLATFORM_TREASURY, resolveYaciNetwork, YaciDevnetProvider } = await import("crypto-fighter-off-chain/escrow");
  const provider = new YaciDevnetProvider(YACI_INDEXER_URL);
  const address = await wallet.getChangeAddress();
  assertWalletUtxosOnChain(await wallet.getUtxos(), await provider.fetchAddressUTxOs(address));
  const treasury = CONFIG.VITE_PLATFORM_TREASURY || PLATFORM_TREASURY;
  if (!/^[0-9a-f]{56}$/i.test(SETTLEMENT_KEY_HASH)) throw new Error("Falta configurar la clave pública del servidor settlement.");
  const escrow = new MatchEscrow({ provider, network: await resolveYaciNetwork(provider), wallet, treasury, settlementKeyHash: SETTLEMENT_KEY_HASH });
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

export function assertWalletUtxosOnChain(walletUtxos, chainUtxos) {
  if (!walletUtxos.length) throw new Error("La wallet conectada no tiene UTxOs disponibles en Yaci local.");
  if (!chainUtxos.length) throw new Error("Yaci local no encuentra UTxOs para la dirección de esta wallet.");
  if (!hasSharedWalletUtxo(walletUtxos, chainUtxos)) throw new Error("La wallet y Yaci local muestran UTxOs distintos; no se pudo confirmar que estén conectadas a la misma red.");
}

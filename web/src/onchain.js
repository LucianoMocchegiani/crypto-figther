const CONFIG = import.meta.env ?? {};
const SETTLEMENT_KEY_HASH = CONFIG.VITE_SETTLEMENT_KEY_HASH || "";
export function chainConfig(config = CONFIG) {
  const localYaci = config.VITE_CARDANO_NETWORK === "local";
  return { localYaci, apiUrl: config.VITE_CARDANO_API_URL || (localYaci ? "/yaci-api/" : "/cardano-api/") };
}
const CHAIN = chainConfig();
export const chainLabel = CHAIN.localYaci ? "Yaci local" : "Preprod";
const cardanoApiUrl = () => new URL(CHAIN.apiUrl, window.location.origin).toString();

async function matchEscrowForWallet(wallet) {
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta prueba solo permite wallets en una red testnet.");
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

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

function lendingConfig(config = CONFIG) {
  const address = config.VITE_LENDING_SCRIPT_ADDRESS;
  const stableUnit = config.VITE_LENDING_STABLE_UNIT;
  const publisher = config.VITE_LENDING_PUBLISHER_ADDRESS;
  const txHash = config.VITE_SETTINGS_SEED_TX_HASH;
  const outputIndex = config.VITE_SETTINGS_SEED_OUTPUT_INDEX;
  const authKeyHash = config.VITE_SETTINGS_AUTH_KEY_HASH;
  const applyDelay = config.VITE_SETTINGS_APPLY_DELAY_MS;
  if (!/^addr_test1[0-9a-z]+$/.test(address ?? "") || !/^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/i.test(stableUnit ?? "")) throw new Error("Falta la configuración pública de lending de Preprod (validator y stablecoin).");
  if (!/^addr_test1[0-9a-z]+$/.test(publisher ?? "") || !/^addr_test1[0-9a-z]+$/.test(config.VITE_PLATFORM_TREASURY ?? "") || !/^[0-9a-f]{64}$/i.test(txHash ?? "") || !/^(0|[1-9]\d*)$/.test(outputIndex ?? "") || !Number.isSafeInteger(Number(outputIndex)) || !/^[0-9a-f]{56}$/i.test(authKeyHash ?? "") || !/^(0|[1-9]\d*)$/.test(applyDelay ?? "") || !Number.isSafeInteger(Number(applyDelay))) {
    throw new Error("Falta la configuración pública del publisher o del deployment Settings de Preprod.");
  }
  return {
    address,
    stableUnit: stableUnit.toLowerCase(),
    stablePolicy: stableUnit.slice(0, 56).toLowerCase(),
    stableTokenName: stableUnit.slice(56).toLowerCase(),
    oraclePublisher: publisher,
    protocolTreasury: config.VITE_PLATFORM_TREASURY ?? "",
    settingsDeployment: { seedUtxo: { txHash, outputIndex: Number(outputIndex) }, authKeyHash, applyDelay: Number(applyDelay) },
  };
}

export function assertLendingScriptAddress(actual, expected) {
  if (actual !== expected) throw new Error("El validator calculado no coincide con VITE_LENDING_SCRIPT_ADDRESS; se bloqueó la transacción.");
}

export function lendingOperationsStatus(config = CONFIG) {
  if (config.VITE_CARDANO_NETWORK === "local") return { ready: false, message: "Las acciones del prestamista solo están disponibles en Preprod, no en Yaci local." };
  try {
    const { stableUnit } = lendingConfig(config);
    return { ready: true, stableUnit, message: "Configuración de prestamista completa; la dirección se coteja antes de firmar." };
  }
  catch (error) { return { ready: false, message: error.message }; }
}

export async function fetchPreprodLoanOffers() {
  const { address, stablePolicy, stableTokenName } = lendingConfigForMarket(CONFIG);
  const stableUnit = stablePolicy + stableTokenName;
  const { BlockfrostProvider } = await import("@meshsdk/core");
  const provider = new BlockfrostProvider(preprodApiUrl());
  const [block, utxos] = await Promise.all([provider.get("blocks/latest"), provider.fetchAddressUTxOs(address)]);
  const now = Number(block.time) * 1000;
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error("Preprod no devolvió una hora de cadena válida.");
  return activeLoanOffers(utxos, address, stableUnit, now);
}

function lendingConfigForMarket(config) {
  const address = config.VITE_LENDING_SCRIPT_ADDRESS;
  const stableUnit = config.VITE_LENDING_STABLE_UNIT;
  if (!/^addr_test1[0-9a-z]+$/.test(address ?? "") || !/^[0-9a-f]{56}(?:[0-9a-f]{2}){0,32}$/i.test(stableUnit ?? "")) throw new Error("Faltan VITE_LENDING_SCRIPT_ADDRESS y VITE_LENDING_STABLE_UNIT para mostrar ofertas de Preprod.");
  return { address, stablePolicy: stableUnit.slice(0, 56).toLowerCase(), stableTokenName: stableUnit.slice(56).toLowerCase() };
}

async function preprodLendingContext(wallet) {
  if (CHAIN.localYaci) throw new Error("Las operaciones de préstamos están configuradas solo para Cardano Preprod, no Yaci local.");
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta operación solo admite wallets testnet en Cardano Preprod.");
  const { settingsDeployment, ...config } = lendingConfig();
  // Keep this heavy module out of the initial UI bundle; load it only when a lender submits an operation.
  const [{ LendingContract, settingsRefFor }, { BlockfrostProvider }] = await Promise.all([
    import("crypto-fighter-off-chain/lending"),
    import("@meshsdk/core"),
  ]);
  config.settings = settingsRefFor(settingsDeployment, 0);
  const provider = new BlockfrostProvider(preprodApiUrl());
  const changeAddress = await wallet.getChangeAddress();
  assertWalletUtxosOnChain(await wallet.getUtxos(), await provider.fetchAddressUTxOs(changeAddress), "Preprod");
  const contract = new LendingContract({ provider, network: "preprod", wallet, ...config });
  assertLendingScriptAddress(contract.address, config.address);
  return contract;
}

export async function submitLendingOffer(wallet, terms) {
  const contract = await preprodLendingContext(wallet);
  const transaction = await contract.createOffer(terms);
  await transaction.sign();
  return transaction.submit();
}

export async function cancelLendingOffer(wallet, utxo) {
  const contract = await preprodLendingContext(wallet);
  const transaction = await contract.cancelOffer(utxo);
  await transaction.sign();
  return transaction.submit();
}

/** Co-signer URL: same origin, proxied by nginx to the artifact oracle. */
const cosignUrl = () => new URL("/artifact-oracle/open/co-sign", window.location.origin).toString();

export function openOfferRequestBody(utxo, collateral, borrowerAddress, utxos) {
  return {
    offerRef: `${utxo.input.txHash}#${utxo.input.outputIndex}`,
    collateral: String(collateral),
    borrowerAddress,
    utxos,
  };
}

/**
 * Accepts a funded offer: the artifact oracle rebuilds the `openOffer`
 * transaction from chain data, adds the publisher's witness and returns the
 * partially signed CBOR. The wallet signs the rest and submits.
 */
export async function acceptPreprodLoanOffer(wallet, utxo, collateral) {
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta operación solo admite wallets testnet en Cardano Preprod.");
  const borrowerAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
  const response = await fetch(cosignUrl(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(openOfferRequestBody(utxo, collateral, borrowerAddress, utxos)),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `El co-firmante respondió HTTP ${response.status}.`);
  if (typeof body.tx !== "string") throw new Error("El co-firmante no devolvió la transacción.");
  const signed = await wallet.signTx(body.tx, true);
  return wallet.submitTx(signed);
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

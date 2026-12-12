import { signMessage } from "./wallet.js";

export const RESULT_METADATA_LABEL = 674;
// shortcut: targets only local Yaci Compose, make configurable when supporting other environments.
const YACI_INDEXER_URL = "http://localhost:18080/api/v1/";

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

export async function publishResultDeclaration(wallet, match, playerId, proof) {
  const metadata = resultDeclarationMetadata(match, playerId, proof);
  if (await wallet.getNetworkId() !== 0) throw new Error("Esta prueba solo permite wallets en una red testnet.");
  const { Transaction, YaciProvider } = await import("@meshsdk/core");
  const provider = new YaciProvider(YACI_INDEXER_URL);
  const address = await wallet.getChangeAddress();
  const walletUtxos = await wallet.getUtxos();
  const chainUtxos = await provider.fetchAddressUTxOs(address);
  if (!hasSharedWalletUtxo(walletUtxos, chainUtxos)) throw new Error("No se pudo confirmar que la wallet esté conectada a esta Yaci local (localhost:18080).");
  const transaction = new Transaction({ initiator: wallet, fetcher: provider, submitter: provider, network: "testnet" })
    .setMetadata(RESULT_METADATA_LABEL, metadata);
  const unsignedTx = await transaction.build();
  return provider.submitTx(await wallet.signTx(unsignedTx));
}

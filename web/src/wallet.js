export function availableWallets(injected = globalThis.cardano) {
  return Object.entries(injected ?? {})
    .filter(([, wallet]) => typeof wallet?.enable === "function")
    .map(([id, wallet]) => ({ id, name: wallet.name || id, provider: wallet }));
}

export async function connectWallet(wallet) {
  if (typeof wallet?.enable !== "function") throw new Error("La wallet no ofrece conexión CIP-30.");
  const api = await wallet.enable();
  if (typeof api?.getNetworkId !== "function") throw new Error("La wallet no implementa getNetworkId de CIP-30.");
  const networkId = await api.getNetworkId();
  if (!Number.isInteger(networkId) || networkId < 0) throw new Error("La wallet devolvió una red inválida.");
  return { name: wallet.name || "Wallet Cardano", networkId };
}

export function networkName(networkId) {
  if (networkId === 0) return "Testnet (CIP-30 no distingue Preview/Preprod/Yaci local)";
  if (networkId === 1) return "Mainnet";
  return `Red ${networkId} no reconocida`;
}

import { Buffer } from "buffer";

export function availableWallets(injected = globalThis.cardano) {
  return Object.entries(injected ?? {})
    .filter(([, wallet]) => typeof wallet?.enable === "function")
    .map(([id, wallet]) => ({ id, name: wallet.name || id, provider: wallet }));
}

export async function connectWallet(id) {
  const provider = globalThis.cardano?.[id];
  if (typeof provider?.enable !== "function") throw new Error("La wallet no ofrece conexión CIP-30.");
  if (!globalThis.process) globalThis.process = (await import("process/browser.js")).default;
  if (!globalThis.Buffer) globalThis.Buffer = Buffer;
  const { BrowserWallet } = await import("@meshsdk/core");
  const api = await BrowserWallet.enable(id);
  if (typeof api.walletInstance?.getNetworkId !== "function") throw new Error("La wallet no implementa getNetworkId de CIP-30.");
  const networkId = await api.getNetworkId();
  if (!Number.isInteger(networkId) || networkId < 0) throw new Error("La wallet devolvió una red inválida.");
  return { name: provider.name || id || "Wallet Cardano", networkId, api };
}

export async function signMessage(wallet, message) {
  const cip30 = wallet?.walletInstance;
  if (typeof cip30?.signData !== "function" || typeof cip30.getChangeAddress !== "function") throw new Error("La wallet no ofrece signData CIP-30.");
  const payload = Array.from(new TextEncoder().encode(message), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return cip30.signData(await cip30.getChangeAddress(), payload);
}

export function networkName(networkId) {
  if (networkId === 0) return "Testnet (CIP-30 no distingue Preview/Preprod/Yaci local)";
  if (networkId === 1) return "Mainnet";
  return `Red ${networkId} no reconocida`;
}

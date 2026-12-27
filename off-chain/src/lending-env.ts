import {
  MeshWallet,
  networkConfig,
  type NetworkInput,
} from "@meshsdk/core";

import { oraclePublicKey } from "./artifact-oracle-service.js";
import { LendingContract, settingsRefFor } from "./lending.js";
import {
  createProvider,
  loadEnv,
  resolveNetwork,
  type ChainEnv,
  type ChainProvider,
} from "./node.js";

const REQUIRED = [
  "LENDING_STABLE_UNIT",
  "LENDING_PUBLISHER_ADDRESS",
  "PLATFORM_TREASURY",
  "SETTINGS_SEED_TX_HASH",
  "SETTINGS_SEED_OUTPUT_INDEX",
  "SETTINGS_AUTH_KEY_HASH",
  "SETTINGS_APPLY_DELAY_MS",
] as const;

function requireEnv(): ChainEnv {
  const loaded = loadEnv();
  if (!loaded.ok) throw new Error(`Missing required configuration: ${loaded.missing.join(", ")}. See .env.example.`);
  const missing = REQUIRED.filter((key) => !(process.env[key] ?? "").trim());
  if (missing.length > 0) throw new Error(`Missing required configuration: ${missing.join(", ")}. See .env.example.`);
  return loaded.env;
}

export async function walletFrom(words: string[], provider: ChainProvider, networkId: 0 | 1): Promise<MeshWallet> {
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

export const publisherWords = () => (process.env.PUBLISHER_MNEMONIC ?? "").trim().split(/\s+/).filter(Boolean);

/** Connects the wallet in MNEMONIC (the borrower/lender) plus the contract config. */
export async function connectLending(words?: string[]) {
  const env = requireEnv();
  const provider = createProvider(env.provider);
  const network: NetworkInput = await resolveNetwork(env, provider);
  const networkId = networkConfig(network).networkId;
  const wallet = await walletFrom(words ?? env.mnemonic, provider, networkId);
  const stableUnit = process.env.LENDING_STABLE_UNIT!.trim().toLowerCase();
  const seed = (process.env.ARTIFACT_ORACLE_SEED ?? "").trim();
  const settings = settingsRefFor(
    {
      seedUtxo: {
        txHash: process.env.SETTINGS_SEED_TX_HASH!.trim(),
        outputIndex: Number(process.env.SETTINGS_SEED_OUTPUT_INDEX),
      },
      authKeyHash: process.env.SETTINGS_AUTH_KEY_HASH!.trim(),
      applyDelay: Number(process.env.SETTINGS_APPLY_DELAY_MS),
    },
    networkId,
  );
  const contract = new LendingContract({
    provider,
    network,
    wallet,
    stablePolicy: stableUnit.slice(0, 56),
    stableTokenName: stableUnit.slice(56),
    oraclePublisher: process.env.LENDING_PUBLISHER_ADDRESS!.trim(),
    protocolTreasury: process.env.PLATFORM_TREASURY!.trim(),
    settings,
    artifactOraclePublicKey: /^[0-9a-f]{64}$/i.test(seed) ? oraclePublicKey(seed) : undefined,
  });
  return { provider, network, networkId, wallet, contract, stableUnit, settings };
}

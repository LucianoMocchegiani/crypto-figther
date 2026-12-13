import { YaciDevnetProvider } from "./yaci-provider.js";
import { resolveYaciNetwork } from "./chain.js";
import { BlockfrostProvider } from "@meshsdk/core";

export function localSettlementConnection(env: Record<string, string | undefined> = process.env) {
  const connection = observerConnection(env);
  if (connection.kind !== "yaci") throw new Error("Settlement is restricted to local Yaci.");
  return connection;
}

export function observerConnection(env: Record<string, string | undefined> = process.env) {
  const indexerUrl = (env.INDEXER_URL ?? "").trim();
  if (indexerUrl) {
    const url = new URL(indexerUrl);
    if (!["localhost", "127.0.0.1", "::1", "yaci"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      throw new Error("Only the local Yaci indexer is allowed.");
    }
    return { kind: "yaci" as const, provider: new YaciDevnetProvider(indexerUrl), resolveNetwork: resolveYaciNetwork };
  }

  if ((env.CARDANO_NETWORK ?? "preprod") !== "preprod") throw new Error("The escrow observer only supports Cardano Preprod or local Yaci.");
  const apiKey = (env.DEMETER_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("DEMETER_API_KEY is required for Cardano Preprod.");
  const url = `https://${apiKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`;
  if (new URL(url).hostname !== `${apiKey}.cardano-preprod.blockfrost-m1.demeter.run`) throw new Error("Invalid Demeter API key.");
  return { kind: "blockfrost" as const, provider: new BlockfrostProvider(url), resolveNetwork: async () => "preprod" as const };
}

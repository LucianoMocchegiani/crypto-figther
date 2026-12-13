import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { YaciDevnetProvider } from "./yaci-provider.js";
import { resolveYaciNetwork } from "./chain.js";
import { findMatchEscrow } from "./match-escrow.js";

loadDotenv({ path: "../.env", override: false });
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
if (!indexerUrl) throw new Error("INDEXER_URL is required; public providers are disabled.");
const host = new URL(indexerUrl).hostname;
if (!["localhost", "127.0.0.1", "::1", "yaci"].includes(host)) throw new Error("Only the local Yaci indexer is allowed.");
const provider = new YaciDevnetProvider(indexerUrl);
const network = await resolveYaciNetwork(provider);
const port = Number(process.env.ESCROW_OBSERVER_PORT ?? 8090);

createServer(async (request, response) => {
  response.setHeader("content-type", "application/json");
  if (request.method !== "GET") {
    response.writeHead(405).end(JSON.stringify({ error: "method not allowed" }));
    return;
  }
  if (request.url === "/healthz") {
    response.writeHead(200).end(JSON.stringify({ ok: true }));
    return;
  }
  const match = request.url?.match(/^\/funding\/([0-9a-f]{64})$/i);
  if (!match) {
    response.writeHead(404).end(JSON.stringify({ error: "not found" }));
    return;
  }
  try {
    const found = await findMatchEscrow(provider, network, match[1]);
    if (!found) {
      response.writeHead(200).end(JSON.stringify({ found: false }));
      return;
    }
    const lovelace = found.utxo.output.amount.find(({ unit }) => unit === "lovelace")?.quantity ?? "0";
    response.writeHead(200).end(JSON.stringify({
      found: true,
      player0: found.datum.player0,
      player1: found.datum.player1,
      treasury: found.datum.treasury,
      deposited0: found.datum.deposited0,
      deposited1: found.datum.deposited1,
      fundingDeadline: found.datum.fundingDeadline,
      lovelace,
    }));
  } catch {
    response.writeHead(503).end(JSON.stringify({ error: "chain state unavailable" }));
  }
}).listen(port, "0.0.0.0");

import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { observerConnection } from "./observer-provider.js";
import { findMatchEscrow } from "./match-escrow.js";

loadDotenv({ path: "../.env", override: false });
const { provider, resolveNetwork } = observerConnection();
const network = await resolveNetwork(provider);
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

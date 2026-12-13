import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { deserializeAddress, MeshWallet } from "@meshsdk/core";
import { YaciDevnetProvider } from "./yaci-provider.js";
import { resolveYaciNetwork } from "./chain.js";
import { MatchEscrow, PLATFORM_TREASURY, findMatchEscrow, type MatchOutcome } from "./match-escrow.js";
import { authorizedSettlementToken, parseSettlementRequest, readSettlementBody } from "./settlement-request.js";

loadDotenv({ path: "../.env", override: false });
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
if (!indexerUrl) throw new Error("INDEXER_URL is required; public providers are disabled.");
const host = new URL(indexerUrl).hostname;
if (!["localhost", "127.0.0.1", "::1", "yaci"].includes(host)) throw new Error("Only the local Yaci indexer is allowed.");
const settlementKeyHash = (process.env.SETTLEMENT_KEY_HASH ?? "").trim().toLowerCase();
const settlementToken = (process.env.SETTLEMENT_SERVICE_TOKEN ?? "").trim();
const settlementMnemonic = (process.env.SETTLEMENT_MNEMONIC ?? "").trim();
if (!/^[0-9a-f]{56}$/.test(settlementKeyHash) || settlementToken.length < 32 || !settlementMnemonic) {
  throw new Error("SETTLEMENT_KEY_HASH, SETTLEMENT_SERVICE_TOKEN (32+ chars), and SETTLEMENT_MNEMONIC are required.");
}
const provider = new YaciDevnetProvider(indexerUrl);
const network = await resolveYaciNetwork(provider);
const port = Number(process.env.ESCROW_OBSERVER_PORT ?? 8090);
const treasury = (process.env.PLATFORM_TREASURY ?? PLATFORM_TREASURY).trim();
const wallet = new MeshWallet({
  networkId: 0,
  fetcher: provider,
  submitter: provider,
  key: { type: "mnemonic", words: settlementMnemonic.split(/\s+/) },
});
await wallet.init();
const settlementAddress = await wallet.getChangeAddress();
if (deserializeAddress(settlementAddress).pubKeyHash !== settlementKeyHash) {
  throw new Error("SETTLEMENT_KEY_HASH does not match the dedicated settlement wallet.");
}
const escrow = new MatchEscrow({ provider, network, wallet, settlementKeyHash, treasury });
let settlementBusy = false;

createServer(async (request, response) => {
  response.setHeader("content-type", "application/json");
  if (request.method === "GET" && request.url === "/healthz") {
    response.writeHead(200).end(JSON.stringify({ ok: true }));
    return;
  }
  if (request.method === "GET") {
    const match = request.url?.match(/^\/funding\/([0-9a-f]{64})$/i);
    if (!match) {
      response.writeHead(404).end(JSON.stringify({ error: "not found" }));
      return;
    }
    try {
      const found = await findMatchEscrow(provider, network, match[1], settlementKeyHash);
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
    return;
  }
  if (request.method !== "POST" || request.url !== "/settle") {
    response.writeHead(404).end(JSON.stringify({ error: "not found" }));
    return;
  }
  if (!authorizedSettlementToken(request.headers.authorization, settlementToken)) {
    response.writeHead(401).end(JSON.stringify({ error: "unauthorized" }));
    return;
  }
  if (settlementBusy) {
    response.writeHead(503).end(JSON.stringify({ error: "settlement worker busy" }));
    return;
  }
  settlementBusy = true;
  try {
    let rawBody: unknown;
    try {
      rawBody = await readSettlementBody(request);
    } catch (error) {
      const tooLarge = error instanceof Error && error.message === "request too large";
      response.writeHead(tooLarge ? 413 : 400).end(JSON.stringify({ error: tooLarge ? "request too large" : "invalid JSON" }));
      return;
    }
    const body = parseSettlementRequest(rawBody);
    if (!body) {
      response.writeHead(400).end(JSON.stringify({ error: "invalid request" }));
      return;
    }
    const { matchId, outcome } = body;
    const found = await escrow.findMatch(matchId);
    if (!found) {
      response.writeHead(200).end(JSON.stringify({ closed: true }));
      return;
    }
    if (!found.datum.deposited0 || !found.datum.deposited1) {
      response.writeHead(409).end(JSON.stringify({ error: "escrow is not fully funded" }));
      return;
    }
    const result: MatchOutcome = outcome === "draw"
      ? { type: "draw" }
      : { type: "winner", seat: outcome === "winner-0" ? 0 : 1 };
    const transaction = await escrow.settleServer(matchId, result);
    await transaction.sign();
    const txHash = await transaction.submit();
    response.writeHead(200).end(JSON.stringify({ closed: true, txHash }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "settlement failed";
    const tooEarly = message.includes("período de settlement");
    response.writeHead(tooEarly ? 425 : 503).end(JSON.stringify({ error: tooEarly ? "settlement window is not open" : "settlement unavailable" }));
  } finally {
    settlementBusy = false;
  }
}).listen(port, "0.0.0.0");

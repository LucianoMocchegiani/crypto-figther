import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { networkConfig } from "@meshsdk/core";
import { decodeArtifactRequest, type SignedArtifactOracleReport } from "./lending.js";
import { observerConnection } from "./observer-provider.js";
import { oraclePublicKey, pickOracleReport, firstBlockAtOrAfter, signArtifactOracleReport } from "./artifact-oracle-service.js";

// Reports and signs the future block for an artifact request. It never submits:
// the beneficiary builds and signs the finalize transaction with the report.
loadDotenv({ path: "../.env", override: false });
loadDotenv({ path: ".env.local", override: false });

const seed = (process.env.ARTIFACT_ORACLE_SEED ?? "").trim();
if (!/^[0-9a-f]{64}$/i.test(seed)) throw new Error("ARTIFACT_ORACLE_SEED (32-byte hex Ed25519 seed) is required.");
const oracleKey = oraclePublicKey(seed);

const { provider, resolveNetwork } = observerConnection();
const networkId = networkConfig(await resolveNetwork(provider)).networkId === 1 ? 1 : 0;
const port = Number(process.env.ARTIFACT_ORACLE_PORT ?? 8091);

// The request's inline datum is in the UTxO the caller already has; pass
// `?address=<requestAddress>&txHash=<hash>` to look it up. Any UTxO on the
// request address is decoded with decodeArtifactRequest (validates the datum).
const server = createServer(async (request, response) => {
  response.setHeader("content-type", "application/json");
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/healthz") {
    response.writeHead(200).end(JSON.stringify({ ok: true, oracleKey, networkId }));
    return;
  }
  const requestId = request.method === "GET" ? url.pathname.match(/^\/report\/([0-9a-f]{64})$/i)?.[1] : undefined;
  const address = url.searchParams.get("address");
  if (!requestId || !address) {
    response.writeHead(404).end(JSON.stringify({ error: "not found: GET /report/{requestId}?address={requestAddress}" }));
    return;
  }
  try {
    const utxos = await provider.fetchAddressUTxOs(address);
    const found = utxos.find((utxo) => {
      if (!utxo.output.plutusData) return false;
      try {
        return decodeArtifactRequest(utxo.output.plutusData, networkId).requestId === requestId.toLowerCase();
      } catch {
        return false;
      }
    });
    if (!found?.output.plutusData) {
      response.writeHead(200).end(JSON.stringify({ ready: false, reason: "request not found" }));
      return;
    }
    const datum = decodeArtifactRequest(found.output.plutusData, networkId);
    const block = await firstBlockAtOrAfter(provider, datum.targetSlot);
    const latest = await provider.fetchLatestBlock();
    if (!latest.height) throw new Error("El último bloque no informa altura.");
    const report = pickOracleReport(datum, block, { hash: latest.hash, slot: BigInt(latest.slot), height: BigInt(latest.height), confirmations: 0 });
    const signed: SignedArtifactOracleReport = { ...report, signature: signArtifactOracleReport(report, seed) };
    response.writeHead(200).end(JSON.stringify({
      ready: true,
      report: { ...signed, targetSlot: signed.targetSlot.toString(), blockSlot: signed.blockSlot.toString(), blockHeight: signed.blockHeight.toString() },
    }));
  } catch (error) {
    response.writeHead(503).end(JSON.stringify({ error: error instanceof Error ? error.message : "oracle unavailable" }));
  }
});

server.listen(port, "0.0.0.0");

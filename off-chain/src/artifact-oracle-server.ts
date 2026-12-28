import { createServer } from "node:http";
import { config as loadDotenv } from "dotenv";
import { networkConfig } from "@meshsdk/core";
import { decodeArtifactRequest, type SignedArtifactOracleReport } from "./lending.js";
import { observerConnection } from "./observer-provider.js";
import { oraclePublicKey, pickOracleReport, firstBlockAtOrAfter, signArtifactOracleReport } from "./artifact-oracle-service.js";
import { cosignOpen, parseOpenCosignRequest, type OpenCosignConfig } from "./open-cosign.js";
import { connectLending, publisherWords } from "./lending-env.js";

// Reports and signs the future block for an artifact request. It never submits:
// the beneficiary builds and signs the finalize transaction with the report.
// It also co-signs `openOffer` so the browser can accept an offer without the
// publisher's key: it rebuilds the transaction from chain data and adds only
// its own witness.
loadDotenv({ path: "../.env", override: false });
loadDotenv({ path: ".env.local", override: false });

const seed = (process.env.ARTIFACT_ORACLE_SEED ?? "").trim();
if (!/^[0-9a-f]{64}$/i.test(seed)) throw new Error("ARTIFACT_ORACLE_SEED (32-byte hex Ed25519 seed) is required.");
const oracleKey = oraclePublicKey(seed);

const { provider, resolveNetwork } = observerConnection();
const networkId = networkConfig(await resolveNetwork(provider)).networkId === 1 ? 1 : 0;
const port = Number(process.env.ARTIFACT_ORACLE_PORT ?? 8091);

// Only configured when the publisher wallet and the public lending settings are
// present; without them POST /open/co-sign answers 503 and the rest of the
// oracle keeps working.
let cosignConfig: OpenCosignConfig | null = null;
if (publisherWords().length > 0) {
  const lending = await connectLending(publisherWords());
  cosignConfig = {
    provider: lending.provider,
    network: lending.network,
    publisher: lending.wallet,
    stableUnit: lending.stableUnit,
    publisherAddress: process.env.LENDING_PUBLISHER_ADDRESS!.trim(),
    treasury: process.env.PLATFORM_TREASURY!.trim(),
    settingsRef: lending.settings,
    artifactOraclePublicKey: oracleKey,
  };
}

// Concurrent co-signs race over the publisher's UTxOs when publishing the price; one at a time.
let coSignChain: Promise<unknown> = Promise.resolve();

async function readJson(request: AsyncIterable<Uint8Array>): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64_000) throw new Error("request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = createServer(async (request, response) => {
  response.setHeader("content-type", "application/json");
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/healthz") {
    response.writeHead(200).end(JSON.stringify({ ok: true, oracleKey, networkId, cosign: Boolean(cosignConfig) }));
    return;
  }
  if (request.method === "POST" && url.pathname === "/open/co-sign") {
    if (!cosignConfig) {
      response.writeHead(503).end(JSON.stringify({ error: "co-signing is not configured" }));
      return;
    }
    try {
      const body = parseOpenCosignRequest(await readJson(request));
      if (!body) {
        response.writeHead(400).end(JSON.stringify({ error: "invalid request" }));
        return;
      }
      // shortcut: serialized per process in memory; use a durable queue if the oracle ever runs more than one replica
      const run = coSignChain.then(() => cosignOpen(cosignConfig!, body));
      coSignChain = run.catch(() => undefined);
      const signed = await run;
      response.writeHead(200).end(JSON.stringify(signed));
    } catch (error) {
      response.writeHead(400).end(JSON.stringify({ error: error instanceof Error ? error.message : "co-sign failed" }));
    }
    return;
  }
  const requestId = request.method === "GET" ? url.pathname.match(/^\/report\/([0-9a-f]{64})$/i)?.[1] : undefined;
  const address = url.searchParams.get("address");
  if (!requestId || !address) {
    response.writeHead(404).end(JSON.stringify({ error: "not found: GET /report/{requestId}?address={requestAddress} | POST /open/co-sign" }));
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

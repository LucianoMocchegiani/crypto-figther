import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { artifactOracleMessage, type ArtifactOracleReport } from "./artifact-oracle.js";

const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export type BlockInfo = { hash: string; slot: bigint; height: bigint; confirmations: number };

const seedBytes = (seed: string) => {
  if (!/^[0-9a-f]{64}$/i.test(seed)) throw new Error("La semilla Ed25519 del oráculo debe tener 32 bytes hexadecimales.");
  return Buffer.from(seed, "hex");
};

export function oraclePublicKey(seed: string): string {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seedBytes(seed)]), format: "der", type: "pkcs8" });
  return createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
}

export function signArtifactOracleReport(report: ArtifactOracleReport, seed: string): string {
  const privateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seedBytes(seed)]), format: "der", type: "pkcs8" });
  return sign(null, artifactOracleMessage(report), privateKey).toString("hex");
}

// Aiken verifies the signature but cannot prove canonicality or confirmations:
// the oracle reports the first canonical block at the target slot or later, and
// only after enough subsequent blocks.
export function pickOracleReport(
  request: { requestId: string; networkId: number; targetSlot: bigint },
  block: BlockInfo,
  latest: BlockInfo,
  minConfirmations = 10,
): ArtifactOracleReport {
  if (block.slot < request.targetSlot) throw new Error("El bloque reportado es anterior al slot objetivo.");
  if (latest.height - block.height < BigInt(minConfirmations)) throw new Error("El bloque reportado todavía no tiene confirmaciones suficientes.");
  return {
    networkId: request.networkId,
    requestId: request.requestId.toLowerCase(),
    targetSlot: request.targetSlot,
    blockSlot: block.slot,
    blockHeight: block.height,
    blockHash: block.hash.toLowerCase(),
  };
}

// `blocks/slot/{n}` has no block when the slot was skipped: fall back to
// `blocks/{hash}/next` from the latest block. Both exist on Blockfrost.
export async function firstBlockAtOrAfter(
  provider: { get: (url: string) => Promise<any> },
  targetSlot: bigint,
): Promise<BlockInfo> {
  const toBlock = (data: any): BlockInfo => ({
    hash: String(data.hash).toLowerCase(),
    slot: BigInt(data.slot),
    height: BigInt(data.height),
    confirmations: Number(data.confirmations ?? 0),
  });
  try {
    return toBlock(await provider.get(`blocks/slot/${targetSlot}`));
  } catch {
    const latest = await provider.get("blocks/latest");
    if (BigInt(latest.slot) < targetSlot) throw new Error("El slot objetivo todavía no se alcanzó en la cadena.");
    return toBlock(await provider.get(`blocks/${latest.hash}/next`));
  }
}

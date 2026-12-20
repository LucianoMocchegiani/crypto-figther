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

// `blocks/slot/{n}` has no block when the slot was skipped — on a real network
// that is the common case, so fall back to walking back from the tip
// (`blocks/{hash}/previous`, 20 blocks per request) to the first block at or
// after the target slot. Blockfrost answers arrays on both endpoints.
export async function firstBlockAtOrAfter(
  provider: { get: (url: string) => Promise<any> },
  targetSlot: bigint,
): Promise<BlockInfo> {
  const asBlocks = (data: any): any[] => (Array.isArray(data) ? data : data ? [data] : []);
  const slotOf = (block: any) => BigInt(block.slot);
  const toBlock = (data: any): BlockInfo => ({
    hash: String(data.hash).toLowerCase(),
    slot: slotOf(data),
    height: BigInt(data.height),
    confirmations: Number(data.confirmations ?? 0),
  });
  try {
    return toBlock(asBlocks(await provider.get(`blocks/slot/${targetSlot}`))[0]);
  } catch {
    let cursor = asBlocks(await provider.get("blocks/latest"))[0];
    if (slotOf(cursor) < targetSlot) throw new Error("El slot objetivo todavía no se alcanzó en la cadena.");
    // shortcut: walks at most 100 pages (2000 blocks) back; deepen it if a report is ever requested that late.
    for (let page = 0; page < 100; page++) {
      const blocks = asBlocks(await provider.get(`blocks/${cursor.hash}/previous`));
      const after = blocks.filter((block) => slotOf(block) >= targetSlot);
      if (after.length === 0) return toBlock(cursor);
      // oldest block of the page still at or after the target (order-agnostic)
      cursor = after.reduce((a, b) => (slotOf(b) < slotOf(a) ? b : a));
      if (blocks.some((block) => slotOf(block) < targetSlot)) break;
    }
    return toBlock(cursor);
  }
}

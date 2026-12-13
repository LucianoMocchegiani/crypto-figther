import { timingSafeEqual } from "node:crypto";

export type SettlementRequest = { matchId: string; outcome: "draw" | "winner-0" | "winner-1" };

export function authorizedSettlementToken(value: string | undefined, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(value ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function readSettlementBody(request: AsyncIterable<Uint8Array>): Promise<unknown> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4096) throw new Error("request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function parseSettlementRequest(body: unknown): SettlementRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).sort().join(",") !== "matchId,outcome") return null;
  const { matchId, outcome } = body as Record<string, unknown>;
  if (typeof matchId !== "string" || !/^[0-9a-f]{64}$/i.test(matchId) || !["draw", "winner-0", "winner-1"].includes(String(outcome))) return null;
  return { matchId, outcome: outcome as SettlementRequest["outcome"] };
}

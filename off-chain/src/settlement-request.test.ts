import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { authorizedSettlementToken, parseSettlementRequest, readSettlementBody } from "./settlement-request.js";

const matchId = "a".repeat(64);

describe("server settlement request boundary", () => {
  it("accepts only a bearer token with an exact match and a closed server outcome", () => {
    expect(authorizedSettlementToken("Bearer secret-token", "secret-token")).toBe(true);
    expect(authorizedSettlementToken("Bearer secret-tokenx", "secret-token")).toBe(false);
    expect(parseSettlementRequest({ matchId, outcome: "winner-1" })).toEqual({ matchId, outcome: "winner-1" });
    expect(parseSettlementRequest({ matchId, outcome: "draw" })).toEqual({ matchId, outcome: "draw" });
  });

  it("rejects malformed, client-extended, or arbitrary payout requests", () => {
    expect(parseSettlementRequest({ matchId: "bad", outcome: "draw" })).toBeNull();
    expect(parseSettlementRequest({ matchId, outcome: "winner-2" })).toBeNull();
    expect(parseSettlementRequest({ matchId, outcome: "draw", address: "addr_test1attacker" })).toBeNull();
    expect(parseSettlementRequest(null)).toBeNull();
    expect(authorizedSettlementToken(undefined, "secret-token")).toBe(false);
  });

  it("limits request bodies before parsing", async () => {
    await expect(readSettlementBody(Readable.from([Buffer.from('{"ok":true}')]))).resolves.toEqual({ ok: true });
    await expect(readSettlementBody(Readable.from([Buffer.alloc(4097)]))).rejects.toThrow("request too large");
  });
});

# Game prototype architecture

This is the local, off-chain game slice. It is deliberately separate from the existing Cardano gift-card components.

```text
web/ (Three.js; rendering, keyboard input)
   │ JSON inputs and authoritative snapshots over WebSocket
   ▼
 game/server/ (Go; main.go transport, matchmaking.go rooms/queues, wallet_auth.go CIP-30 challenges)
   │ calls only the public combat API
   ▼
game/combat/ (Go; deterministic rules and state, no network or rendering)
```

`game/combat` is the reusable rules package. It owns the simulation state and advances it by one integer tick; it has no wall-clock, HTTP, or UI dependency. `game/server` owns connections and calls `Match.Step`; the browser can send controls but cannot submit damage, positions, or a match result. The UI draws received state and interpolates positions for presentation only.

The browser is split by responsibility: `web/src/main.js` owns input, WebSocket, and HUD updates; `web/src/visuals/stage.js` sets up the renderer and lighting; `arena.js` builds reusable stage geometry; `fighter.js` builds and animates a fighter from authoritative player state. Visuals are procedural Three.js meshes (no copied game assets), so later character and arena variants can reuse the factories without changing combat or transport.

The lobby offers casual off-chain play and a separate on-chain test mode. Guests and connected wallets share casual matchmaking; on-chain entry requires a testnet CIP-30 wallet to sign a server challenge before any room or queue assignment. The server stores only the payment-key hash, never pairs the same key in both seats, and preserves mode/identity when promoting a queued client. Both modes share the global in-memory `MAX_ROOMS` limit (32 by default; Compose sets it to 32). Result declarations are only available in on-chain test rooms; the tribunal remains disabled. This mode does not deposit funds, pay winners, or validate combat, and the queue is not persistent or multi-instance.

The sword has neutral/lateral/down light and heavy variants for ground and air, using provisional directional hitboxes. Heavy charges for up to 60 ticks and executes on release; charge scales both damage and horizontal knockback. Defense cancels an attack or charge. Holding down crouches on the ground and fast-falls in the air. Attack variant, charge, and crouch state are included in authoritative snapshots for rendering. The match clock starts when both slots are connected; if either player disconnects during a live match, ticks pause for up to 30 seconds while the server keeps the state in memory. A reconnect token resumes the same slot; expiry cancels without penalty. This is not durable across reloads or server restarts, and it is not an on-chain verifier.

## Run

```sh
docker compose up --build
```

Open <http://localhost:5173> in two browser tabs and choose the same mode on both. Casual accepts guests and shares one queue; on-chain test requires a different testnet wallet in each browser session and asks each to sign a fee-free access challenge. It is only an identity/matchmaking test and never deposits ADA. Cancel returns to the lobby; after a match, the result stays in the arena until a player chooses **Volver al lobby**. Use `A`/`D` or the arrow keys to move, `Space` to jump, `S` to crouch (ground) or fast-fall (air), `Shift` to defend, `J` for a light attack, and hold/release `K` to charge/execute a heavy attack. The server also exposes `GET /healthz` on port 8080. Stop with `Ctrl+C`.

For local checks without Docker:

```sh
go test ./...
cd web && npm ci && npm run build
```

## Protocol

The browser sends a text WebSocket message such as:

```json
{"type":"input","input":{"move":1,"jump":false,"down":false,"defense":false,"light":true,"heavy":false}}
```

For on-chain mode, the first server message is `{ "type": "wallet.challenge", "mode": "onchain", "challenge": "<64 hex chars>" }`; the client must answer with a CIP-30 signature before matchmaking. The server assigns player 0 or 1 and broadcasts the room mode in `{ "type": "state", "mode": "casual|onchain", "matchId": "<64 hex chars>", "match": ... }`. Input shape, movement range, payload size, mode, signatures, and WebSocket origin are checked at the server boundary.

## Important limitations

- A room has no account identity or anti-cheat/authentication; never expose it as a public wager server.
- Match rule constants are provisional. Startup, active, recovery, hitstun, dodge duration/cooldown and wall-clock pacing still need calibration against gameplay.
- The Go combat core and JavaScript lab implement sword light/heavy variants and a two-hit light combo, but no state-by-state parity test guarantees equivalence. Values remain provisional.
- Cardano transactions, escrow, other weapon profiles, longer combos, projectiles, durable reconnects, production matchmaking (durable queues, multi-instance/region routing), and production observability are out of scope. The in-memory guest room allocation and temporary reconnect flow are documented in [`spec/matchmaking.md`](../spec/matchmaking.md).

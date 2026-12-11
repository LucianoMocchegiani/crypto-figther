# Game prototype architecture

This is the local, off-chain game slice. It is deliberately separate from the existing Cardano gift-card components.

```text
web/ (Three.js; rendering, keyboard input)
   │ JSON inputs and authoritative snapshots over WebSocket
   ▼
 game/server/ (Go; room, input validation, 60 Hz loop, transport)
   │ calls only the public combat API
   ▼
game/combat/ (Go; deterministic rules and state, no network or rendering)
```

`game/combat` is the reusable rules package. It owns the simulation state and advances it by one integer tick; it has no wall-clock, HTTP, or UI dependency. `game/server` owns connections and calls `Match.Step`; the browser can send controls but cannot submit damage, positions, or a match result. The UI draws received state and interpolates positions for presentation only.

The browser is split by responsibility: `web/src/main.js` owns input, WebSocket, and HUD updates; `web/src/visuals/stage.js` sets up the renderer and lighting; `arena.js` builds reusable stage geometry; `fighter.js` builds and animates a fighter from authoritative player state. Visuals are procedural Three.js meshes (no copied game assets), so later character and arena variants can reuse the factories without changing combat or transport.

The lobby offers casual off-chain play in one test region. Players may join as guests or connect a CIP-30 wallet locally; both options use the same in-memory 1v1 rooms and FIFO capacity queue. Wallet connection only reads the wallet name and network in the browser: no address is sent to the server, no signature or transaction is requested, and the connection does not authenticate identity. When `MAX_ROOMS` is reached (32 by default; Compose sets it to 32), extra clients wait until capacity is released. Rooms and the queue are in memory, not a persistent or multi-instance matchmaking service. On-chain match recording/verification is not implemented.

The match uses a neutral light attack and a charged heavy attack with provisional values. Heavy charges for up to 60 ticks and executes on release; defense cancels a charge. Holding down crouches on the ground and fast-falls in the air. Attack, charge, and crouch state are included in authoritative snapshots for rendering. The match clock starts when both slots are connected; if either player disconnects during a live match, ticks pause for up to 30 seconds while the server keeps the state in memory. A reconnect token resumes the same slot; expiry cancels without penalty. This is not durable across reloads or server restarts, and it is not an on-chain verifier.

## Run

```sh
docker compose up --build
```

Open <http://localhost:5173> in two browser tabs, optionally connect a CIP-30 wallet or continue as a guest, then press **Buscar partida** in each. Both identities share the same off-chain queue. Cancel returns to the lobby; after a match, either player can return to the menu and start a fresh round. Use `A`/`D` or the arrow keys to move, `Space` to jump, `S` to crouch (ground) or fast-fall (air), `Shift` to defend, `J` for a light attack, and hold/release `K` to charge/execute a heavy attack. The server also exposes `GET /healthz` on port 8080. Stop with `Ctrl+C`.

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

The server assigns player 0 or 1 and broadcasts `{ "type": "state", "match": ... }` snapshots. Input shape, movement range, payload size, and WebSocket origin are checked at the server boundary.

## Important limitations

- A room has no account identity or anti-cheat/authentication; never expose it as a public wager server.
- Match rule constants are provisional. Startup, active, recovery, hitstun, dodge duration/cooldown and wall-clock pacing still need calibration against gameplay.
- The current core is a Go port of the small JavaScript laboratory simulation, not the full protocol/specification. Keep both only as reference until equivalence tests cover the intended rules.
- Cardano transactions, escrow, directional weapon variants, combos, projectiles, durable reconnects, production matchmaking (durable queues, multi-instance/region routing), and production observability are out of scope. The in-memory guest room allocation and temporary reconnect flow are documented in [`spec/matchmaking.md`](../spec/matchmaking.md).

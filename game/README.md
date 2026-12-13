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

The lobby offers casual off-chain play and a separate on-chain test mode targeting Preprod; local Yaci remains available for development. On-chain entry requires a testnet CIP-30 wallet to sign a server challenge; the server binds the two wallet addresses to the escrow and starts combat only after both deposits are observed. At match end, a dedicated settlement worker submits the server's result; any wallet can refund both players after timeout. Preprod end-to-end settlement has not yet been verified. There is no tribunal, and the operator is trusted to decide the winner. Both modes share the global in-memory `MAX_ROOMS` limit (32 by default; Compose sets it to 32); rooms and settlement retry state are not durable or multi-instance.

The sword has neutral/lateral/down light and heavy variants for ground and air, using provisional directional hitboxes. Heavy charges for up to 60 ticks and executes on release; charge scales both damage and horizontal knockback. Defense cancels an attack or charge. Holding down crouches on the ground and fast-falls in the air. Attack variant, charge, and crouch state are included in authoritative snapshots for rendering. The match clock starts when both slots are connected; if either player disconnects during a live match, ticks pause for up to 30 seconds while the server keeps the state in memory. A reconnect token resumes the same slot; expiry cancels without penalty. This is not durable across reloads or server restarts, and it is not an on-chain verifier.

## Run

The Preprod Compose stack requires `SETTLEMENT_KEY_HASH` (public payment-key hash), `SETTLEMENT_SERVICE_TOKEN` (random secret shared only by game server and worker), and `SETTLEMENT_MNEMONIC` (dedicated throwaway Preprod wallet, never commit it). Keep secrets in a git-ignored local environment file. The web build also needs the same public key hash as `VITE_SETTLEMENT_KEY_HASH`; only the hash is public.

```sh
docker compose up --build
```

Open <http://localhost:5173> in two browser tabs and choose the same mode on both. Casual accepts guests and shares one queue; on-chain requires distinct testnet wallets and a fee-free access challenge. Funding and settlement use only Preprod tADA in the deployed build; a local development build can target Yaci. After a match, the result stays in the arena until a player chooses **Volver al lobby**. Use `A`/`D` or the arrow keys to move, `Space` to jump, `S` to crouch (ground) or fast-fall (air), `Shift` to defend, `J` for a light attack, and hold/release `K` to charge/execute a heavy attack. The server also exposes `GET /healthz` on port 8080. Stop with `Ctrl+C`.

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
- The escrow prototype targets Preprod with local-Yaci development support and is unaudited; its Preprod end-to-end flow is unverified and it has no tribunal, durable settlement queue, restart recovery, multi-instance coordination, or production key management. Other weapon profiles, longer combos, projectiles, durable reconnects, production matchmaking, and observability remain out of scope. The in-memory room allocation and temporary reconnect flow are documented in [`spec/matchmaking.md`](../spec/matchmaking.md).

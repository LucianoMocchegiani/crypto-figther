# System architecture

Crypto Fighter is a browser-based fighting game with an off-chain authoritative game server and a separate Cardano escrow flow for test matches. This document describes the current implementation in `develop`; proposals and prototypes are called out explicitly.

## Runtime components

```text
Browser (web/, Vite + Three.js)
  ├─ WebSocket: player input, room state, appearance IDs
  │       ↓
  │  Go game server (game/server/)
  │       ├─ matchmaking and in-memory rooms
  │       └─ deterministic combat core (game/combat/)
  └─ HTTPS: Cardano reads through the Nginx API proxy
          ↓
      Demeter Blockfrost-compatible Preprod API

Go game server ── internal authenticated HTTP ──> escrow observer (off-chain/)
                                                     ├─ observes escrow funding
                                                     └─ builds/signs/submits server settlement

Aiken validators (on-chain/)
  └─ match_escrow: enforces funding, authorized settlement, and timeout refunds
```

- **Browser:** renders the game and sends controls over WebSocket. It displays server snapshots; client-side rendering/interpolation is presentation only. In on-chain mode, the player connects a CIP-30 wallet and signs a short-lived server challenge before matchmaking. The browser never receives the settlement mnemonic.
- **Game server:** assigns players to casual or on-chain rooms, validates input at the connection boundary, and runs the authoritative Go combat simulation. It reports the result to the settlement worker; it is trusted to choose the winner because the validator does not replay or verify combat.
- **Combat core:** deterministic Go rules/state, isolated from networking and rendering. The browser cannot submit positions, damage, or a final result.
- **Off-chain services:** TypeScript/MeshJS builds player funding/refund transactions and runs the escrow observer. The observer reads chain state and accepts settlement requests only from the game service using an internal bearer token. It checks that the configured mnemonic derives the configured public payment-key hash before starting.
- **Cardano:** `match_escrow.ak` is parameterized by the settlement key hash. It constrains the permitted settlement window and payouts to the player addresses in the datum; after timeout, anyone can submit the full refund. The script does not decide whether the server-reported winner is fair.

## Network and deployment

The deployed Compose configuration targets **Cardano Preprod** through Demeter's Blockfrost-compatible API. Nginx proxies browser chain requests so the provider key is not bundled into JavaScript; the escrow observer uses the same provider. Yaci DevKit is an optional local development/test network, not the deployed escrow network. The off-chain provider selects local Yaci when a permitted local `INDEXER_URL` is configured and otherwise requires Preprod configuration.

Compose separates the web frontend, Go game server, and escrow observer. Yaci and its viewer are opt-in under the `devnet` profile. The server/worker are configured with a dedicated throwaway Preprod wallet; only its public key hash is needed by the validator and browser build. Never expose the mnemonic or service token in the frontend or repository.

## Other on-chain code

- `lending.ak` is a validator prototype for individual stablecoin loans backed by ADA. The UI can read configured Preprod offers, but accepting offers remains disabled; the local simulator is not an on-chain loan flow.
- `giftcard.ak` contains the generated gift-card mint/redeem example and uses IOG `contracts-library` Settings. It is separate from game escrow and is not part of match settlement.
- Weapon randomness and full on-chain combat validation are specifications only; they are not implemented by these components.

## Trust boundaries and limitations

- Casual matches are off-chain and do not use the escrow flow. On-chain test rooms require wallet challenge authentication and observed funding before starting the match.
- The operator is trusted to report the result. The validator fixes who can submit settlement and where funds go, but provides no tribunal or independent combat verification.
- Rooms, matchmaking, reconnect state, and settlement retry state are in memory. They are not durable or coordinated across multiple server instances.
- Preprod end-to-end settlement and the 0.3 ADA inline-datum reserve against live minimum-UTxO/fee parameters have not been verified. This is a test-ADA prototype, unaudited and not for Mainnet or real funds.
- Script addresses and policy IDs depend on script parameters. The repository README intentionally leaves deployment identifiers pending until verified on Preprod.

## Repository map

| Path | Responsibility |
|---|---|
| `web/` | Browser client, rendering, wallet connection, and chain API proxy config |
| `game/server/` | Go WebSocket/HTTP server, matchmaking, room lifecycle, wallet challenge |
| `game/combat/` | Authoritative combat simulation |
| `on-chain/` | Aiken validators and validator tests |
| `off-chain/` | MeshJS transaction builders, chain provider, escrow observer/worker |
| `devnet/` | Yaci DevKit local workflow and integration tests |
| `simulation/` | Local combat/loan reference models; not transaction submission |
| `blueprint/` | Generated CIP-57 Plutus blueprint |
| `spec/` | Protocol and feature specifications; some are proposals rather than implemented behavior |

See [the game-specific guide](../game/README.md) for local run instructions and controls, and the root [README](../README.md) for build, test, and deployment commands.

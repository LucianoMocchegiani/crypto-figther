# Crypto Fighter

Crypto Fighter is a browser-based 1v1 platform fighter built for Cardano: fast, skill-driven duels designed to grow into a competitive economy powered by ADA prizes, community events, and collectible artefacts.

**Live demo:** [lucianomocchegiani.tech](https://lucianomocchegiani.tech) — use a CIP-30 wallet configured for Cardano Preprod and test ADA for the on-chain mode.

## Team

Solo project by **Luciano Julian Mocchegiani**: [website](https://lucianomocchegiani.xyz/) · [LinkedIn](https://www.linkedin.com/in/luciano-mocchegiani/).

## Game economy

Crypto Fighter turns every duel into a chance to compete, earn, and bring the community together. Players enter ADA duels for a prize; open rooms will let spectators join the excitement with their own predictions. Alongside competition, a peer-to-peer lending market gives players a path to collectible NFT artefacts, making the economy part of the game's long-term progression.

```text
PLAYERS                         DUEL ECONOMY
Player A ── ADA contribution ─┐
                              ├──> match_escrow.ak ──> 1v1 fight ──> Winner's prize
Player B ── ADA contribution ─┘                              └────> Small platform fee*

SPECTATORS                     OPEN COMMUNITY ROOMS (next)
Fans ── ADA prediction ──> Public duel room ──> Winning predictions share the pool*
                                                       └────> Small platform fee*

LENDERS + PLAYERS              ARTEFACT ECONOMY
Lender ── stablecoin ──> Funded loan offer
                              │
Player ── ADA collateral ──> lending.ak ──> Stablecoin to player
                              │                    │
                              └── Repay principal + interest
                                                   ├──> Lender earns interest
                                                   ├──> Player unlocks collateral
                                                   └──> Eligible loan rewards: collectible NFT artefacts
```

**Three connected growth engines:**

- **ADA duels:** each match creates a prize worth competing for. The `match_escrow.ak` validator holds each player's prize contribution and guarantee, then directs the prize to the winner under the match rules. The business model is designed to take a small, clearly disclosed share of the prize contribution to support the platform; player guarantees remain separate.
- **Spectator betting:** upcoming public rooms will turn matches into community events. Spectators will be able to predict the winner, share in a pool when correct, and help create more activity around every duel.
- **Lending and artefacts:** `lending.ak` supports individual offers funded in stablecoin and backed by ADA collateral. Players borrow against collateral, repay the agreed principal and interest, and recover their remaining ADA; successful loan journeys can unlock cosmetic NFT rewards. The rewards add collectible identity and progression without changing combat power.

The economic loop is simple: **fight → attract an audience → grow the community → collect artefacts → come back for the next duel.**

\* Platform fees, public spectator pools, and their payout rules are part of the planned economy and will be disclosed in each room's terms.

See [funds-in-play design](spec/funds-in-play.md) and [ADA-collateral lending design](spec/ada-collateral-loans.md) for the detailed flows.

## Project docs

- [Hackathon delivery checklist](consigna-entrega.md)
- [Hackathon rules overview (English translation)](reglas-hackaton.md)
- [System architecture](docs/architecture.md)
- [Result declarations and future combat validation](spec/combat-protocol.md)
- [Cardano wallet and local result flow](spec/wallet.md)
- [Combat rules design draft](spec/combat-rules.md)
- [Casual and on-chain test matchmaking](spec/matchmaking.md)
- [Game architecture and local run](game/README.md)

## Repository layout

```
crypto-fighter/
├── game/                       # Authoritative Go combat simulation and server
├── web/                        # Browser client and Three.js visuals
├── on-chain/                   # Aiken validators
├── off-chain/                  # MeshJS transaction and observer services
├── devnet/                     # Yaci DevKit local development network
├── blueprint/                  # CIP-57 Plutus blueprint
├── spec/                       # Protocol and feature specifications
├── docs/                       # System architecture and project documentation
└── README.md
```

## Quick Start

```bash
just build    # Build all components (on-chain first, so the blueprint exists)
just test     # Build the blueprint, then run every component's tests in order
just clean    # Remove build artifacts
```

### Start the frontend locally

With Node.js 22 or later available, build the local off-chain package and start Vite:

```bash
just build-off-chain
cd web
npm install
npm run dev
```

This starts the browser frontend only; the game server and Cardano services are separate. See [game architecture and local run](game/README.md) for the full game setup.

## Development

`build`, `test`, and `clean` run from the top level. Some components also expose a long-running `dev` — a watch mode, a local devnet, or a REPL. Not every component has one (it's optional), so check with `just -f <dir>/Justfile --list` and run it directly, e.g. `just -f <dir>/Justfile dev`.

When a component provisions a local devnet, its `dev` writes the connection details into `.env` and the off-chain component connects to it automatically; with no local devnet it falls back to Demeter's Blockfrost-compatible API (needs `DEMETER_API_KEY`). You never wire this by hand — it follows the presence of `INDEXER_URL` in `.env`.

## Run locally against Cardano Preprod

`compose.yaml` builds the web app, game server, and escrow observer from this checkout (no published app images and no Yaci). Copy `.env.example` to the ignored `.env.local`, fill in its Preprod credentials and the treasury/settlement wallet details, then run:

```powershell
Copy-Item .env.example .env.local
# Edit .env.local; never commit or share its mnemonic, API key, or service token.
docker compose --env-file .env.local -f compose.local.yaml config --quiet
docker compose --env-file .env.local -f compose.local.yaml up --build -d
```

Open `http://localhost:8088`; stop the local stack with `docker compose --env-file .env.local -f compose.local.yaml down`. This connects to public Preprod, not a local chain: the configured treasury/settlement wallet and player wallets must be throwaway wallets funded only with tADA. Any on-chain actions submit real transactions to Preprod.

## Deploy the game against Cardano Preprod

The deployed Compose stack uses Demeter's Blockfrost-compatible Preprod API for both the browser's chain requests (proxied by Nginx so the key is not bundled into JavaScript) and the escrow observer. It contains no Yaci services; local Yaci is isolated in `compose.devnet.yaml`.

The deployed stack and server-authorized match settlement target Cardano Preprod. For this deployment, the treasury and settlement signer are the same wallet (as requested); this departs from the safer dedicated-wallet design in the specs and concentrates risk. Use only a throwaway Preprod wallet with tADA, never a wallet protecting valuable funds.

`docker-compose.vps.yaml` holds the deployed stack and every variable it needs, inline. Fill in the Demeter key, that wallet's 24-word mnemonic and payment-key hash, and a random 32+ character service token in the VPS copy only, then run:

```sh
chmod 600 docker-compose.vps.yaml
# Edit the empty values in the VPS copy; never commit them or paste them into VITE_* settings.
docker compose -f docker-compose.vps.yaml pull web escrow-observer
docker compose -f docker-compose.vps.yaml up -d web escrow-observer artifact-oracle
```

Settlement environment map:

| Variable | Consumer | Purpose |
|---|---|---|
| `SETTLEMENT_MNEMONIC` | `escrow-observer` only | Signs the on-chain settlement transaction and pays its fee. Secret; never build into the web image. |
| `SETTLEMENT_KEY_HASH` | `escrow-observer` and web build (`vars.SETTLEMENT_KEY_HASH`) | Public payment-key hash; observer checks it matches the mnemonic, and the web uses it to initialize the escrow with the same authorized signer. |
| `SETTLEMENT_SERVICE_TOKEN` | `game-server` and `escrow-observer` | Internal bearer auth for the server's `POST /settle` request. It is not a Cardano key and is not used on-chain. |
| `PLATFORM_TREASURY` | web build, `game-server`, and `escrow-observer` | Public treasury address stored/checked in escrow terms. By current decision it is the same wallet as the settlement signer. |
| `DEMETER_API_KEY` | Nginx web proxy and `escrow-observer` | Private Preprod API credential; Nginx proxies browser chain requests so the key is not shipped to JavaScript. |
| `ARTIFACT_ORACLE_SEED` | `artifact-oracle` only | 32-byte hex Ed25519 seed that signs the artifact oracle report. Its public key must equal `artifactOraclePublicKey` in the request policy: rotating it re-parameterizes the policy. Secret. |
| `PUBLISHER_MNEMONIC` | `artifact-oracle` and `artifact-cli` | 24-word mnemonic of the oracle publisher that co-signs every `openOffer`. Secret; never build into the web image. Without it `POST /open/co-sign` answers 503 and the borrower acceptance stays disabled. |

The `artifact-oracle` service reuses the `crypto-figther-off-chain` image (the whole `off-chain/` code: escrow observer, oracle and CLI) and overrides only the command (`node dist/artifact-oracle-server.js`), so no extra image is published; it has no published port and is reachable only inside the Compose network (`GET /report/{requestId}?address=...`, `GET /healthz`, `POST /open/co-sign`). The co-sign endpoint lets the browser accept a funded offer without holding the publisher's key: the web posts its address, its UTxOs and the offer reference, the oracle reads the offer and a fresh price from chain, rebuilds the `openOffer` transaction, adds only the publisher's witness and returns the partially signed CBOR for the wallet to sign and submit. Nginx exposes only `/artifact-oracle/open/co-sign` (POST, rate-limited); the borrower acceptance in the lending UI stays disabled when `PUBLISHER_MNEMONIC` is absent (the endpoint answers 503).

The `artifact-cli` service (profile `cli`, not started by `up -d`) is a one-off runner for the lending and artifact cycle, inside the same network so it can reach the oracle: `docker compose -f docker-compose.vps.yaml run --rm artifact-cli price | offer ... | open ... | repay ... | request ... | finalize ... | cancel ...`. Fill its two mnemonics and the public lending settings in the VPS copy only.

Set the same public payment-key hash as the GitHub Actions repository variable `SETTLEMENT_KEY_HASH`; the build embeds only this hash in the web client, while the mnemonic stays in `docker-compose.vps.yaml` (VPS) or `.env.local` (local stack) for the server worker. Derive the hash locally from that file (from `off-chain/`; this prints only the public hash):

```sh
node --input-type=module -e "import { config } from 'dotenv'; import { MeshWallet, deserializeAddress } from '@meshsdk/core'; config({ path: '../.env.local' }); const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: process.env.SETTLEMENT_MNEMONIC.trim().split(/\s+/) } }); await wallet.init(); console.log(deserializeAddress(await wallet.getChangeAddress()).pubKeyHash);"
```

The worker checks that the mnemonic derives the configured hash at startup and needs Preprod tADA separately for transaction fees. The CIP-30 player wallets must also be on Preprod and funded with test ADA. Because the treasury and settlement signer are the same by decision, that wallet pays the worker's fees and its key authorizes settlement; keep only tADA there. Never use a mainnet wallet or a phrase protecting real funds, and never paste the phrase into chat, logs, shell history, `VITE_*`, or Git.

Push image changes to `develop` only after reviewing and testing them; the image-publishing workflow refreshes the `:develop` tags. Verify the observer starts with `docker compose -f docker-compose.vps.yaml --env-file .env.local logs --tail=50 escrow-observer`; the public proxy can be checked with `curl -fsS https://lucianomocchegiani.tech/cardano-api/blocks/latest`. Demeter's Blockfrost-compatible API is the Preprod provider accepted for this project. The browser-facing API proxy is public and rate-limited, but requests still consume the Demeter project's quota; rotate the key if it is exposed.

The lending UI can publish and cancel lender offers on Cardano Preprod. Configure these public GitHub Actions repository variables before building the web image: `VITE_LENDING_SCRIPT_ADDRESS`, `VITE_LENDING_STABLE_UNIT` (policy id + hex asset name), `VITE_LENDING_PUBLISHER_ADDRESS`, and the Settings deployment fields `VITE_SETTINGS_SEED_TX_HASH`, `VITE_SETTINGS_SEED_OUTPUT_INDEX`, `VITE_SETTINGS_AUTH_KEY_HASH`, `VITE_SETTINGS_APPLY_DELAY_MS`. The Settings fields come from the public deployment record produced by `settings-init`; none of these values is a secret. For local Vite development, copy `web/.env.example` to `web/.env.local`. Offer actions stay disabled until the full configuration is present; before signing, the client reconstructs the parameterized lending validator and requires its address to equal `VITE_LENDING_SCRIPT_ADDRESS`, checks the wallet's UTxOs against Preprod, and rejects mainnet/Yaci wallets. The UI lists only funded, unexpired offers and allows the connected lender to cancel their own. Publishing locks the stablecoin principal and a 2 ADA reserve; cancellation returns both, while the wallet pays the network fee separately. Until a trusted price feed is authenticated on-chain, borrower acceptance remains disabled; the local simulator remains separate and does not submit transactions.

## On-chain: Aiken

The `on-chain/` directory contains the smart contract logic written in Aiken.

```bash
just build-on-chain
just test-on-chain
```

## Off-chain: MeshJS

The `off-chain/` directory contains the transaction building and submission logic written in TypeScript.

```bash
just build-off-chain
just test-off-chain
```

## contracts-library Settings (beta)

The lending validator reads the protocol's **Settings** instance to pause new loan openings; repayments and liquidations are unaffected. Its validator ships precompiled in `@contracts-library/meshjs`, so it is not in `blueprint/plutus.json`. Manage the instance from the off-chain component:

```bash
just -f off-chain/Justfile settings-init          # launch Settings; saves settings.json
just -f off-chain/Justfile pause                  # block new loan openings
just -f off-chain/Justfile unpause
```

The library is pre-release and not audited: its behavior and script hashes may change between v0.x versions.

## Devnet: Yaci DevKit

The local devnet uses its separate Compose file (isolated from both Preprod and production):

```bash
just -f devnet/Justfile compose
```

This creates the Yaci chain automatically; its indexer uses host port `18080` because the game server owns `8080`. The off-chain component reads its endpoint from `.env`. Stop the devnet and clear those settings with `just -f devnet/Justfile clean`; its named volume preserves chain data. The official interactive DevKit distribution and the ephemeral `just test-integration` path remain available; see [`devnet/README.md`](devnet/README.md).

```bash
just test-integration
```

## Preprod deployment identifiers

Add the verified Cardano Preprod script addresses and applicable policy IDs here after deployment. Values are intentionally marked pending rather than guessed.

| On-chain component | Script address | Policy ID (if applicable) |
|---|---|---|
| Match escrow | Pending | Pending |
| ADA-collateral lending | Pending | Pending |

## Credits and third-party components

The initial repository scaffold was generated with [cardano-init](https://github.com/input-output-hk/cardano-init). The project-specific game, protocol, specifications, and procedural visuals were created by the team member listed above; the 3D fighters and arenas use procedural Three.js geometry rather than copied game assets.

The project builds on third-party tools and libraries: [Aiken](https://aiken-lang.org/) and its standard library, [MeshJS](https://meshjs.dev/), IOG's [contracts-library](https://github.com/input-output-hk/contracts-library) (used for lending protocol Settings; beta and unaudited), [Yaci DevKit](https://github.com/bloxbean/yaci-devkit) for local development, [Three.js](https://threejs.org/) for browser rendering, and the Go [CIP-30](https://github.com/cardano-foundation/go-cip-30) and [Gorilla WebSocket](https://github.com/gorilla/websocket) libraries. [Demeter](https://demeter.run) provides the Blockfrost-compatible Preprod API; it is an infrastructure service, not copied project code.

## Network

The deployed on-chain game targets **Preprod** via Demeter; the settlement worker rejects other public networks. Local Yaci remains available only through `compose.devnet.yaml` or the `devnet/` tools. CIP-30 reports only a generic testnet network ID, so the browser also checks the wallet's UTxOs against the configured Preprod provider. Do not configure Preview or Mainnet for match escrow settlement.

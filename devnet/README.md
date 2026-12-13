# Devnet — Yaci DevKit

[Yaci DevKit](https://devkit.yaci.xyz) runs a private Cardano **devnet** on your
machine: a local node plus the **Yaci Store** indexer, which exposes a
**Blockfrost-compatible API** (`http://localhost:8080/api/v1/`). You deploy and
exercise your contracts against it end-to-end — no public testnet, no real
funds. A built-in faucet tops up test wallets on demand.

It is a development/testing tool, never deployed, which is why it fills the
**devnet** role rather than infrastructure.

## Docker command reference

See [docker.md](docker.md) for the project Compose commands to start, inspect, stop, and reset the local Yaci service.

## Tasks

| Command | What it does |
|---|---|
| `just test` | **Self-contained integration test.** Uses the npm Yaci CLI to start a throwaway devnet, runs the smoke test, then tears it down. If the CLI isn't installed, it skips (CI remains green). |
| `just compose` | Start the pinned Yaci DevKit service from the root `compose.devnet.yaml`, create the chain, and write its connection details into `../.env`. |
| `just dev` | Start the official Docker distribution interactively; create the chain with `create-node -o --start`. |
| `just clean` | Stop either devnet and clear the connection details from `../.env` (the Compose volume is preserved). |
| `just build` | No-op (a devnet has nothing to build). |

Alternative: use the official interactive DevKit distribution workflow:

1. Install and start the official Yaci DevKit Docker distribution (see below).
2. Run `just -f devnet/Justfile dev`, then enter `create-node -o --start` at the Yaci CLI prompt.
3. Press Ctrl-C to leave the CLI; the containers keep running for off-chain development.
4. Run `just -f devnet/Justfile clean` when you want to stop the containers.

`just test` remains the separate npm-based ephemeral integration path, driven by
`scripts/devnet-test.sh` (start → wait for chain/faucet → smoke test → teardown).

## How off-chain connects to it

`just dev` writes the standard connection keys into the shared `../.env`:

```
INDEXER_URL=http://localhost:<devnet-port>/api/v1/
INDEXER_PORT=<devnet-port>
YACI_ADMIN_URL=http://localhost:10000
```

The project Compose workflow uses port `18080`; the official interactive distribution uses `8080`.

Off-chain components read `INDEXER_URL` and, when it is set, talk to this local
devnet (MeshJS uses its `YaciProvider`); when it is absent they fall back to a
public provider (Demeter's Blockfrost-compatible API). Nothing about the off-chain code is
Yaci-specific — it just reacts to the presence of `INDEXER_URL`. This is the
interface contract's connection seam, owned by whichever component provisions a
local endpoint.

## Browser wallet on the local devnet

Use [Yano](https://github.com/bloxbean/yano-wallet), Yaci DevKit's CIP-30 browser connector, and configure it for the running local devnet. The frontend discovers it through `window.cardano` like any other CIP-30 wallet. Fund its test address with the DevKit faucet (`topup <address> <amount>`). Lace on Preview is a public testnet wallet, not a connection to this local chain.

CIP-30 `getNetworkId()` returns `0` for both local devnets and public testnets, so the current frontend cannot confirm the selected chain. Yano is under active development and unaudited; use it only with local test funds.

## Installing the Docker DevKit

Install Docker Desktop (or Docker Engine with the Compose plugin), then install
the official Yaci DevKit distribution. On Windows, run the repo's `just`
commands from WSL2 or Git Bash with Docker available:

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://devkit.yaci.xyz/install.sh | bash
```

Restart the shell if needed so `devkit` is on `PATH`. The upstream distribution
provides its own Docker Compose files and `devkit start` / `devkit stop` wrapper;
this repo intentionally uses that supported setup instead of maintaining a
second copy of Yaci's service configuration. See the [official Docker setup](https://devkit.yaci.xyz/getting-started/docker).

The separate automated `just test` lifecycle uses the npm CLI:

```bash
npm install -g @bloxbean/yaci-devkit
```

## Funding test wallets

Inside the running devnet shell you can top up any address:

```
devnet:default> topup addr_test1... 1000
```

or fund programmatically from off-chain via the admin API at `YACI_ADMIN_URL`
(MeshJS: `await provider.addressTopup(address, lovelace)`).

## Extending the test

`integration.test.mjs` is dependency-free (Node's built-in `fetch`). It checks
that the devnet serves protocol parameters and that the on-chain blueprint (if
built) loads. Grow it into real deploy/spend round-trips as your protocol takes
shape — add a `package.json` and a richer test runner if you outgrow plain Node.

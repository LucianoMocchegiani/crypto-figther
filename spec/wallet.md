# Wallet access and match-result declarations

> Status: CIP-30 authenticates access to test rooms; escrow pays according to a server-decided result. The flow targets Preprod and retains local Yaci for development, but Preprod end-to-end behavior is unverified. It is not trustless and has no tribunal.

## Casual matches

- Casual matches remain off-chain; guests and wallet-connected users share a queue. Connecting a wallet is optional and does not change the mode.
- The browser discovers injected providers through `window.cardano`; MeshJS `BrowserWallet` requests CIP-30 permission only when the player selects a wallet.
- In casual mode, neither the address nor proof of control is sent to the server, and the room rejects declarations.
- Disconnecting in the game only clears the local reference; it does not revoke the extension's permission.

## Test on-chain rooms

- To enter the on-chain queue, the client must connect a CIP-30 wallet with network ID `0` (testnet). The server issues a random, single-use challenge with a 30-second deadline.
- The wallet signs `crypto-fighter/queue/v1|onchain|<challenge>` using CIP-30 `signData`, with no fee or transaction. Before creating/assigning a room, the server verifies the signature, embedded address, payment credential, and testnet network; it retains only the payment-key hash.
- On-chain rooms/queues are separate from casual ones. The server does not match a payment key against itself and preserves the key when promoting a queued connection.
- CIP-30 does not distinguish Preview/Preprod/Yaci by network ID; the browser fixes the provider to Preprod and requires its UTxOs to match the Preprod indexer, while the server checks only that the wallet is testnet.

## Result settlement

- The game server fixes win/draw and asks a worker to build and submit a transaction using a dedicated operational wallet. Players do not publish metadata or claims.
- The wallet's payment-key hash is fixed as a validator parameter. The transaction must carry its signature; the contract determines amounts and pays only the player addresses committed in the datum.
- The server wallet pays the fee separately from escrow; its private funds are not included in the web bundle. Timeout refund does not require the server key and returns both full deposits.
- The key hash is public and must match between worker and frontend. The mnemonic is stored only as a server environment secret; never commit it or add it to `VITE_*` variables.
- The operator remains a trusted arbiter: the contract does not verify combat. There is no tribunal or result recovery after restart; only Preprod and local Yaci are configured.

## Trust boundaries

A CIP-30 challenge signature proves control of a key for joining a queue; it does not prove distinct human identity, that combat happened, or that the result is correct. Server settlement concentrates trust in the operator. Use only tADA on Preprod or disposable funds on local Yaci; do not use real ADA.

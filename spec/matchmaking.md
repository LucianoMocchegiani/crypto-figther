# Local casual and test on-chain matchmaking

> Status: implemented in `game/server`. On-chain rooms are authenticated prototypes; they do not fund or settle matches.

## Modes and access

- The lobby lets the player choose Casual or test On-chain. The mode is sent when opening `/ws`; the server accepts only `casual` or `onchain`.
- Guests and wallet-connected users share the casual queue. A wallet is optional and its address/proof is not transmitted in this mode.
- On-chain mode requires a CIP-30 testnet wallet. Before creating a room or joining the queue, the server issues a random, single-use challenge; the browser signs it with `signData` and the server verifies the payment key and testnet network. The connection has a 30-second deadline. This is not a transaction and has no fee.
- Rooms are assigned only to players in the same mode. In on-chain mode, the payment-key hash is held in memory and the same key cannot occupy both seats. This does not prove the players are different people.
- In `assigned`, `waiting`, and `state` messages, the server communicates the room mode. The final CIP-30 declaration works only for on-chain rooms and must use the same key authenticated on entry.

## Room assignment

- The server searches for an open room of the same mode with a free seat; if none exists, it creates a room unless `MAX_ROOMS` is reached.
- Each room admits at most two clients. Casual combat starts when both seats are filled; test on-chain mode first enters cosmetic preparation and countdown, without representing deposits or funds in play. A one-player room waits for an opponent.
- Room selection does not promise order or priority. `matchId` values are public identifiers sent in `waiting` and `state`.
- `MAX_ROOMS` globally limits casual and on-chain rooms, waiting or active. Default is `32`; when configured, it must be a positive integer.
- At the limit, the authenticated connection is kept in an in-memory FIFO queue. The `queued` message confirms it is waiting for capacity; promotion preserves mode and wallet key.
- A disconnect/cancellation while queued removes the connection; if disconnection races with assignment, that room is released.

## Lifecycle

- Rooms advance in a shared loop at 60 ticks per second.
- In test on-chain mode, after an opponent is found, the server starts two minutes of preparation and a 30-second countdown. It sends phase and deadline; combat ticks do not advance until the countdown ends.
- During preparation, the client sends wardrobe cosmetic IDs; the server validates the catalog, relays them to both seats, and rejects changes after the deadline. Selection locks when countdown starts. It has no combat effect and is not wallet-owned inventory.
- If a player disconnects during an active match, the server pauses ticks and keeps state for up to 30 seconds. A random token resumes the same seat; expiration cancels the match without penalty.
- At match end, players remain on the result screen with keepalives; there is no automatic return. When a player exits or disconnects, the room closes and capacity is freed.
- Rooms, tokens, authenticated keys, and matches exist only in memory. Restarting the server deletes them.

## Known limitations

This is not durable or multi-instance matchmaking: it has no cross-region routing, reload recovery, persistence, or economic protection. Challenge verification proves control of a testnet payment key; it does not prove human identity, combat integrity, or membership in local Yaci. Current on-chain mode does not lock funds, enforce guarantees, provide bilateral acceptance, or operate a tribunal.

Mode assignment, identity preservation in the queue, and rejection of repeated keys within a room are tested in `game/server/main_test.go`; wallet messages are tested in `game/server/main_test.go` and `web/src/wallet.test.js`.

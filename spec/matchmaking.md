# Casual matchmaking and test on-chain rooms

> Status: implemented in `game/server`. On-chain rooms use wallet challenge authentication and the escrow flow targets Preprod; local Yaci remains available for development. Preprod end-to-end settlement is unverified, and the server is trusted to choose the result.

## Modes and access

- The lobby lets players choose Casual or On-chain. The mode is sent when opening `/ws`; the server accepts only `casual` or `onchain`.
- Guests and wallet-connected users share the casual queue. A wallet is optional and its address/proof is not sent to the server in this mode.
- On-chain mode requires a CIP-30 testnet wallet. Before creating a room or joining the queue, the server issues a random, single-use challenge; the browser signs it with `signData` and the server verifies the payment key and testnet network. The challenge has a 30-second deadline. This is not a transaction and has no fee.
- Rooms are assigned only to players in the same mode. In on-chain mode, the payment-key hash is held in memory and the same key cannot occupy both seats. This does not prove the players are different people.
- In `assigned`, `waiting`, and `state` messages, the server communicates the room mode. The final CIP-30 declaration works only for on-chain rooms and must use the same key authenticated on entry.

## Room assignment

- The server searches for an open room of the same mode with a free seat; if none exists, it creates a room unless `MAX_ROOMS` is reached.
- Each room admits at most two clients. Casual combat starts when both seats are filled. On-chain mode starts with a funding phase; combat does not start until both deposits are observed. A one-player room waits for an opponent.
- On-chain terms use Cardano Preprod, 1 ADA contribution and 2 ADA guarantee per player, a 0.3 ADA inline-datum reserve paid by the initializer, and separate network fees. The reserve/minimum-UTxO and fee assumptions still need validation against live Preprod parameters.
- Room selection does not promise order or priority. `matchId` values are public identifiers sent in `waiting` and `state`.
- `MAX_ROOMS` globally limits casual and on-chain rooms, waiting or active. Default is `32`; when configured, it must be a positive integer.
- At the limit, the authenticated connection is kept in an in-memory FIFO queue. The `queued` message confirms it is waiting for capacity; promotion preserves mode and wallet key.
- A disconnect/cancellation while queued removes the connection; if disconnection races with assignment, that room is released.

## Lifecycle

- Rooms advance in a shared loop at 60 ticks per second.
- In on-chain mode, after an opponent is found, players have up to two minutes to fund. The game server polls the escrow observer and advances only after both deposits, player addresses, treasury, amount, and deadline match the room terms.
- Once funding is confirmed, the room enters two minutes of preparation and then a 30-second countdown. Phase and deadline are server-reported; combat ticks do not advance before countdown ends.
- During preparation, the client sends wardrobe cosmetic IDs; the server validates the catalog, relays them to both seats, and rejects changes after the deadline. Selection locks when countdown starts. It has no combat effect and is not wallet-owned inventory.
- Combat runs off-chain. The server fixes win/draw and the dedicated settlement worker attempts to settle the escrow in its on-chain window. If settlement is unavailable or times out, anyone may submit the complete refund after the validator deadline. The Preprod end-to-end path has not yet been verified.
- If a player disconnects during an active match, the server pauses ticks and keeps state for up to 30 seconds. A random token resumes the same seat; expiration cancels the match without penalty. This room state is in memory, not durable across process restart.
- At match end, players remain on the result screen with keepalives; there is no automatic return. When a player exits or disconnects, the room closes and capacity is freed.
- Rooms, tokens, authenticated keys, and matches exist only in memory. Restarting the server deletes them; settlement fallback is the permissionless timeout refund.

## Known limitations

This is not durable or multi-instance matchmaking: it has no cross-region routing, reload recovery, persistence, or economic protection. Challenge verification proves control of a testnet payment key; it does not prove human identity, combat integrity, or membership in local Yaci. The MVP trusts the server to choose a winner and has no tribunal. Use test ADA only; do not enable real-fund play.

Mode assignment, identity preservation in the queue, and rejection of repeated keys within a room are tested in `game/server/main_test.go`; wallet messages are tested in `game/server/main_test.go` and `web/src/wallet.test.js`.

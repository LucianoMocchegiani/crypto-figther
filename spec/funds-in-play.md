# Funds-in-play mode: design

> MVP prototype targeting Cardano Preprod through Demeter, with local Yaci retained for development: each player funds 1 ADA prize contribution plus a 2 ADA guarantee; the server submits settlement from a dedicated wallet, and the validator permits a full permissionless refund after timeout. There is no tribunal and the server is trusted to decide the result. Preprod end-to-end settlement remains unverified; use test ADA only, never real ADA or Mainnet.

## Match lifecycle

All durations below are maximum phase lengths. The authoritative phase and deadline must not depend on a browser timer. A client displays the server/contract-reported phase and remaining time.

| Phase | Limit | Entry condition and behavior | Exit condition |
|---|---:|---|---|
| Match found: terms, funds-in-play, and guarantee | 2 min | Start only after two on-chain players are assigned to a room. Both review and accept identical terms, then deposit the agreed funds-in-play amount and guarantee. | Enter preparation only after both deposits are confirmed on-chain. If the deadline expires first, do not start the fight; each confirmed deposit becomes individually refundable to its original player. |
| Preparation | 2 min | Show the existing visual wardrobe choices for each player. Each player may change their own selection and inspect the opponent's server-accepted selection. | Lock both selections when the authoritative timer expires; proposed first version uses the full window with no early-ready shortcut. |
| Countdown | 30 sec | Keep both selections locked and show the countdown. | Start combat when the deadline expires. |
| Combat | 3 min max | Run the current match rules off-chain. | The game server fixes the result when the game ends or its combat limit expires; the contract later gates settlement by chain time. |
| Server settlement window | 10 min | The server submits the final combat result using its dedicated settlement wallet after the on-chain window opens (6 minutes after the funding deadline). | The validator accepts one signed settlement before the deadline; after it expires, anyone may submit a full refund for both players. |
| Settlement | No duration defined | Execute the one permitted payout/refund outcome and close the match. | Terminal state; a match must not settle twice. |

Cardano validators do not submit transactions themselves. The game server triggers settlement when the chain window opens; its dedicated wallet signs and pays the settlement fee. If the server fails or does not settle before the deadline, either player (or another wallet) may submit the complete refund and pay that transaction fee from its own inputs. Restart recovery is not durable; timeout refund is the fallback.

## Step 1 design: terms, funds-in-play, and guarantee

The 2-minute limit starts only when both players have been assigned to an on-chain room, not while either player is waiting for a rival. The settlement flow now targets Preprod through Demeter; local Yaci remains available for development. Preview and Mainnet must be rejected. Each player locks exactly 1 ADA of funds-in-play plus a 2 ADA guarantee (3 ADA total), in addition to paying their own transaction fees from wallet inputs. The initializer also funds a 300,000-lovelace inline-datum reserve (3.3 ADA total at initialization), returned when the escrow closes. This reserve was estimated on local Yaci and must be checked against Preprod minimum-UTxO and transaction parameters before deposits are enabled; Preprod end-to-end behavior is not yet verified.

### Required flow

1. The room publishes one canonical set of terms: Cardano Preprod network, match ID, terms version, 1,000,000 lovelace funds-in-play per player, 2,000,000 lovelace guarantee per player, 3,000,000 lovelace economic deposit per player, a 300,000-lovelace inline-datum reserve paid by the initializer, and the funding deadline.
2. Both players review and accept the same terms. A different amount, network, version, or deadline means the terms do not match and funding cannot proceed. Each player's own on-chain deposit transaction is their acceptance; a browser flag or server message alone is not consent.
3. The initializer creates the inline-datum escrow and funds the additional 300,000-lovelace reserve; the second wallet submits its 3,000,000-lovelace economic deposit. The reserve owner is fixed in the datum and receives it back on every terminal path. Each deposit binds this match, seat, participant payment credential, and exact agreed amounts; neither player nor the game server may redirect the other player's refund.
4. A deposit is `pending` until observed on-chain; wallet approval or transaction submission alone does not count as funded. The UI must show per-player states (`not started`, `pending`, `confirmed`) and the shared deadline.
5. Preparation begins only after both exact deposits are confirmed and the escrow state matches the accepted terms. The contract, not a browser timer or server-side flag, must enforce this gate.

### Timeout and safety behavior

- If the 2-minute deadline expires before both deposits are confirmed, the match is cancelled and combat never starts. Any deposit already confirmed becomes refundable only to its original participant; refund submission is permissionless, but the destination is fixed by the escrow terms.
- The refund transaction fee is paid by its submitter from separate wallet inputs; it must not silently reduce the locked amount returned to the player. Each depositor still pays the network fee for their own deposit transaction.
- A late deposit must not revive a cancelled match. The contract must reject it or make it immediately refundable under the same fixed-recipient rule.
- The server/UI may report chain observations, but cannot claim a deposit is final based only on wallet approval, a mempool response, or an in-memory state. Confirmation-depth and reorganization policy remain to be defined for each supported network.
- The operator holds a dedicated settlement key, but it can only spend this escrow by signing the validator-authorized settlement; payouts remain fixed to the player addresses in the datum. This explicitly trusts the server to choose the winner. The key must never be shipped in the browser, repository, or logs.

### Still open for this phase

- Amounts and settlement outcomes are fixed for this prototype: 1 ADA prize contribution, 2 ADA guarantee per player, and 0.3 ADA reserve from the initializer. Configurable presets and revenue fees are out of scope.
- Preprod confirmation depth/reorganization handling and public-network timing are not designed; validate them before enabling Preprod deposits.
- Reassess the 2-minute funding deadline after wallet prompts and Preprod confirmation behavior are tested; do not assume local Yaci timings apply.

## Step 2 design: preparation and opponent equipment

The future funded mode's 2-minute preparation phase starts only after the contract-confirmed funding gate has been satisfied. The current test-only implementation starts this phase after matchmaking without a funding gate and must never be presented as a funded match. A wallet prompt or a server message must not satisfy that future gate.

### Required flow

1. Both players enter a preparation screen for the same `matchId`. Show the remaining server/contract-reported time and each player's own character preview plus the opponent's preview.
2. Reuse only the current allowlisted appearance loadout: body preset, head, torso, legs, and accessory. These selections are visual cosmetics only; do not call them owned items, combat equipment, or stat modifiers.
3. The local wardrobe is currently stored in browser `localStorage`. On joining this phase, the client submits only the versioned stable IDs; the match server validates each ID against the same catalog and becomes the source of truth for both clients. Render the opponent's server-accepted loadout read-only. Do not publish wallet addresses as part of appearance data.
4. A player may edit their own loadout until the authoritative deadline. Each accepted change updates both views during preparation. Reject changes from the opponent's seat, unknown slot/item IDs, malformed versions, and all changes after the deadline.
5. When the 2-minute deadline expires, freeze the last valid server-accepted loadout for each seat and enter the 30-second countdown. Both clients receive the same frozen loadouts; reconnecting must restore the same phase, deadline, and selections rather than resetting the timer.
6. The first version has no early-ready shortcut: the full preparation window remains available so both players can inspect the opponent's current choices. A later change needs an explicit design decision.

### Boundaries and failure cases

- Loadout validation and synchronization are match-server responsibilities; a browser-local choice alone is not match state. Stable catalog IDs are accepted, never arbitrary meshes, URLs, colors, or client-supplied item definitions.
- The current room server keeps room state in memory and only reconnects within its grace period. That is not sufficient for funded matches: restart/outage recovery and whether a disconnect pauses or consumes preparation time must be designed before real deposits are enabled.
- Since the current wardrobe has no gameplay effects, locking it is a presentation snapshot only. It must not change combat simulation, hitboxes, or settlement.
- A timer expiring changes protocol phase; it does not itself perform an on-chain transaction.

### Still open for this phase

- Confirm whether the opponent's preview should update live (proposed) or only reveal the final locked loadout. Live updates are simpler with the existing two-minute preparation and reveal no wallet identity.
- Define funded-room disconnect, reconnect, and server-restart behavior so no player can lose access to locked funds or gain extra preparation time.

## MVP result and settlement

This rule targets Preprod and local Yaci testing only; it does not authorize Preview or Mainnet deposits. Preprod use remains blocked on end-to-end and economic-parameter verification.

- The game server is the result authority. When a match ends, it sends the winner or draw to a settlement worker; no player claim or tribunal is part of this MVP.
- The validator is parameterized with the dedicated settlement wallet's payment-key hash. Only a transaction signed by that key can settle before the deadline, and the contract enforces the payout to the two player addresses already stored in the datum.
- **Winner:** the winner receives both 1 ADA contributions (2 ADA prize) and their 2 ADA guarantee; the other player receives their 2 ADA guarantee.
- **Draw:** each player receives their 1 ADA contribution and 2 ADA guarantee.
- The initializer's 0.3 ADA inline-datum reserve is returned to its original owner on every terminal path. No fee or platform revenue is deducted from escrow; the settlement wallet pays its transaction fee from separate inputs.
- Settlement is valid after `fundingDeadline + 6 minutes` and before the following 10-minute deadline. After the deadline, any wallet can refund the complete 3 ADA economic deposit to each player and return the reserve; the refund submitter pays the fee from its own inputs.
- Settlement is one-shot because it consumes the escrow UTxO. The server currently keeps retry state in memory only; after a server restart, the fallback is the permissionless timeout refund.

This deliberately trusts the server to pick the correct winner: a compromised or faulty operator could choose an unfair result, but the validator cannot redirect escrow payouts to an arbitrary address or spend the funds without the configured settlement key. Protect that key as a secret; publish only its hash. No tribunal, penalties, or platform fee is implemented.

## Equipment in the first presentation

The preparation design above reuses the existing visual wardrobe and its server-validated, frozen loadout. This is not owned inventory or combat-stat equipment; gameplay-affecting equipment remains out of scope until separately defined.

## Implementation and release boundaries

1. Preprod is selected explicitly by the client and worker; the browser verifies that wallet UTxOs are also returned by the fixed Preprod provider. CIP-30's testnet network ID alone cannot distinguish Preview, Preprod, or local Yaci.
2. Preparation, countdown, combat, and the 10-minute server settlement window are bounded by server/contract deadlines. The validator authorizes a settlement only with the configured key and fixed player outputs; client assertions cannot release funds.
3. Configure the dedicated settlement wallet's payment-key hash consistently in the server worker and web build. Keep its mnemonic secret and never commit it or put it in the browser image.
4. Funding timeout refunds the confirmed deposit only to its original player. After the settlement deadline, complete refunds to both players are permissionless and preserve the reserve owner. Preprod confirmation/reorganization behavior, minimum-UTxO requirements, fees, and server-outage recovery still require integration testing.
5. There is no tribunal or fallback for choosing the correct winner; the operator is trusted for the MVP result. Do not describe the flow as trustless or use real funds.

Even after Preprod test-ADA flows pass, this prototype must not be described as a real-money game or enabled on Mainnet. Production use requires a separate security review/audit; Preview remains unsupported.

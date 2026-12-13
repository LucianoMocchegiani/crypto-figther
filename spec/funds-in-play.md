# Funds-in-play mode: design

> Economic design only. The on-chain test mode now includes a 2-minute cosmetic preparation phase and a 30-second countdown after matchmaking, with server-synchronized appearance; it still does not accept deposits, lock ADA, settle a match, or run a tribunal. The tribunal control remains disabled. The test phases do not simulate or satisfy the future funding gate. Do not accept real funds until the open rules and contract are complete and audited.

## Match lifecycle

All durations below are maximum phase lengths. The authoritative phase and deadline must not depend on a browser timer. A client displays the server/contract-reported phase and remaining time.

| Phase | Limit | Entry condition and behavior | Exit condition |
|---|---:|---|---|
| Match found: terms, funds-in-play, and guarantee | 2 min | Start only after two on-chain players are assigned to a room. Both review and accept identical terms, then deposit the agreed funds-in-play amount and guarantee. | Enter preparation only after both deposits are confirmed on-chain. If the deadline expires first, do not start the fight; each confirmed deposit becomes individually refundable to its original player. |
| Preparation | 2 min | Show the existing visual wardrobe choices for each player. Each player may change their own selection and inspect the opponent's server-accepted selection. | Lock both selections when the authoritative timer expires; proposed first version uses the full window with no early-ready shortcut. |
| Countdown | 1 min | Keep both selections locked and show the countdown. | Start combat when the deadline expires. |
| Combat | 3 min max | Run the current match rules. | Enter judging when the game ends, or when the limit expires using the current game timeout result. |
| Judging | 10 min | Each player may confirm the result or request a tribunal. Direct settlement requires both to confirm the same result. | If both confirm, settle the agreed result. If a tribunal is requested, funds remain locked pending a future tribunal process. If neither player responds before timeout, apply the agreed draw rule below. |
| Settlement | No duration defined | Execute the one permitted payout/refund outcome and close the match. | Terminal state; a match must not settle twice. |

A phase deadline is not itself an on-chain action: Cardano contracts do not wake up and send transactions. The contract must expose a safe transition/refund/settlement that can be submitted after its validity deadline. The exact transaction and fee payer for each path remain to be designed.

## Step 1 design: terms, funds-in-play, and guarantee

The 2-minute limit starts only when both players have been assigned to an on-chain room, not while either player is waiting for a rival. The first implementation is restricted to the local Yaci devnet; it must reject Preview, Preprod, and Mainnet configuration. Each player locks exactly 1 ADA of funds-in-play plus a 2 ADA guarantee (3 ADA total), in addition to paying their own transaction fees from wallet inputs. The player who initializes the inline-datum escrow also funds a 300,000-lovelace minimum-UTxO reserve (3.3 ADA total at initialization); this reserve is returned to that player when the escrow closes and is not a platform fee. It is based on the current local Yaci estimate of 2.25844 ADA and must be revalidated against actual network parameters before any other network is supported.

### Required flow

1. The room publishes one canonical set of terms: local Yaci network, match ID, terms version, 1,000,000 lovelace funds-in-play per player, 2,000,000 lovelace guarantee per player, 3,000,000 lovelace economic deposit per player, a 300,000-lovelace inline-datum reserve paid by the initializer, and the funding deadline.
2. Both players review and accept the same terms. A different amount, network, version, or deadline means the terms do not match and funding cannot proceed. Each player's own on-chain deposit transaction is their acceptance; a browser flag or server message alone is not consent.
3. The initializer creates the inline-datum escrow and funds the additional 300,000-lovelace reserve; the second wallet submits its 3,000,000-lovelace economic deposit. The reserve owner is fixed in the datum and receives it back on every terminal path. Each deposit binds this match, seat, participant payment credential, and exact agreed amounts; neither player nor the game server may redirect the other player's refund.
4. A deposit is `pending` until observed on-chain; wallet approval or transaction submission alone does not count as funded. The UI must show per-player states (`not started`, `pending`, `confirmed`) and the shared deadline.
5. Preparation begins only after both exact deposits are confirmed and the escrow state matches the accepted terms. The contract, not a browser timer or server-side flag, must enforce this gate.

### Timeout and safety behavior

- If the 2-minute deadline expires before both deposits are confirmed, the match is cancelled and combat never starts. Any deposit already confirmed becomes refundable only to its original participant; refund submission is permissionless, but the destination is fixed by the escrow terms.
- The refund transaction fee is paid by its submitter from separate wallet inputs; it must not silently reduce the locked amount returned to the player. Each depositor still pays the network fee for their own deposit transaction.
- A late deposit must not revive a cancelled match. The contract must reject it or make it immediately refundable under the same fixed-recipient rule.
- The server/UI may report chain observations, but cannot claim a deposit is final based only on wallet approval, a mempool response, or an in-memory state. Confirmation-depth and reorganization policy remain to be defined for each supported network.
- No operator-held keys or server custody are part of this design. Funds remain locked by a validator until a contract-authorized preparation transition or refund is possible.

### Still open for this phase

- The current Yaci prototype uses fixed amounts of 1 ADA funds-in-play and 2 ADA guarantee per player; configurable presets are not part of this design. The guarantee supports silence settlement only while the actual settlement fee is at most 500,000 lovelace (4 × F ≤ 2 ADA).
- The Cardano-specific acceptance/deposit transaction and datum/redeemer format, network confirmation policy, and maximum time allowance suitable for public-network block timing.
- Whether the initial 2-minute timeout remains sufficient once wallet prompts, transaction fees, and network confirmation are measured. Do not extend or shorten it without testing and updating the terms.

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

## Agreed outcome intent

The following rules are approved for a local-Yaci-only implementation; they do not authorize Preview, Preprod, or Mainnet deposits.

- **Both players confirm the same result:** pay the winner both 1 ADA funds-in-play amounts (2 ADA total), and deduct `2 × F` from each player's 2 ADA guarantee (`4 × F` total). The actual settlement transaction fee `F` is paid from that total; the remaining `3 × F` is platform revenue. The winner still pays their own deposit fee.
- **Exactly one player responds, or the players confirm conflicting results:** refund each player's 1 ADA funds-in-play and 2 ADA guarantee in full. Tribunal remains disabled and there is no penalty or platform charge in this case; the settlement transaction fee is paid by its submitter outside the escrow.
- **Neither player responds during the 10-minute judging period:** declare a draw and return each player's 1 ADA funds-in-play. Deduct `4 × F` from each player's 2 ADA guarantee (`8 × F` total); the actual timeout-settlement transaction fee `F` is paid from that total, and the remaining `7 × F` is platform revenue. Return the remaining guarantees. The validator must reject settlement if the charge exceeds either player's guarantee. Any revenue too small for a valid output must go through a pre-seeded accumulator and be forwarded to the configured platform-revenue address once minimum-UTxO requirements are met.
- **Cheating is established by a future tribunal:** use the cheater's guarantee to reimburse the reporting player for the tribunal cost, add compensation for that player's transaction fees, and send any remainder to the platform-revenue address. This remains unimplemented; raffle allocations are deferred.
- **A tribunal is requested:** the current tribunal button remains disabled. Until a dispute-resolution path exists, the implementation must not accept funds for a flow where a tribunal can be invoked.

`F` means the fee field of the single final settlement transaction. For the two chargeable outcomes above, the escrow funds that transaction fee from its inputs; it is not also paid separately by the submitter. Charges are per player, while the actual fee is paid only once: therefore revenue is the combined per-player charges minus the actual fee. The builder must calculate the final fee and charge together, and the validator must verify the fee, deductions, and outputs. The charge is based on the final transaction's actual fee, not an estimate or a claim to reimburse historical fees that the validator cannot discover trustlessly. Reject settlement if the per-player charge exceeds that player's remaining guarantee (so normal settlement requires `2 × F ≤ 2 ADA` and bilateral silence requires `4 × F ≤ 2 ADA`).

For this Yaci-only version, configure one explicit platform-treasury address and commit it immutably to each escrow instance. Use the address already provided (`addr_test1qqe3y4mhhknw3pgz508gfc3truxq24xx3je84fzvc0pqt68mxzmnsw8lmd9a9kxude7twv30s4f4gdc3xksv50fnk8vsfvruem`) as the sole destination for platform revenue and any future tribunal remainder. Do not split or route funds to a raffle pool yet; revisit prize-pool allocation separately. Revenue below minimum UTxO must be added to a pre-seeded accumulator; the accumulator's seed and any ADA reserved to maintain its minimum are not fees or revenue.

## Equipment in the first presentation

The preparation design above reuses the existing visual wardrobe and its server-validated, frozen loadout. This is not owned inventory or combat-stat equipment; gameplay-affecting equipment remains out of scope until separately defined.

## Implementation and release boundaries

1. The first implementation is Yaci-local only and must fail closed unless it can prove the wallet's UTxOs are on the configured local Yaci chain. CIP-30's testnet network ID by itself cannot distinguish Yaci from Preview or Preprod.
2. The 2-minute preparation, 30-second countdown, 3-minute combat, and 10-minute judging windows are fixed. Settlement must be contract-validated; a server timeout or client assertion cannot release funds.
3. The provided platform-treasury address must be configured and validated for local Yaci before a match can accept deposits; it is committed in the escrow terms. All current revenue routes there; no raffle-pool address or split is used. No default/operator key is embedded in the app.
4. Funding timeout refunds confirmed deposits only to their original wallet credentials. Late deposits cannot restart a match. Exact chain confirmation/reorganization behavior and reliable recovery after server outage must pass local integration tests before any public testnet use.
5. This initial implementation has no functional tribunal. Conflicting results and unilateral response refund both players fully. If cheating is suspected, funds cannot be moved by an unavailable tribunal action; do not describe it as resolved.
6. The cheating-reimbursement policy is future scope and still needs tribunal fee, compensation calculation, insufficient-guarantee handling, and resolution for inconclusive/no-cheating outcomes.

Even after local Yaci tests pass, this prototype must not be described as a real-money game or enabled on Preview, Preprod, or Mainnet. A public deployment requires a separate security review/audit and explicit network-configuration changes.

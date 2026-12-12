# Funds-in-play mode: design

> Economic design only. The on-chain test mode now includes a 2-minute cosmetic preparation phase and a 1-minute countdown after matchmaking, with server-synchronized appearance; it still does not accept deposits, lock ADA, settle a match, or run a tribunal. The tribunal control remains disabled. The test phases do not simulate or satisfy the future funding gate. Do not accept real funds until the open rules and contract are complete and audited.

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

The 2-minute limit is the current proposed maximum; it starts only when both players have been assigned to the on-chain room, not while either player is waiting in matchmaking.

### Required flow

1. The room publishes one canonical set of terms: network, match ID, terms version, each player's funds-in-play amount, each player's guarantee, and the funding deadline. Amounts are denominated in lovelace and must be identical for both seats.
2. Both players review and accept the same terms. A different amount, network, version, or deadline means the terms do not match and funding cannot proceed. Each player's own on-chain deposit transaction is their acceptance and funding; a client-side flag or server message alone is not consent.
3. Each wallet submits its own deposit transaction to the match escrow. Deposits may arrive in either order, but each transaction must bind the deposit to this match, seat, participant payment credential, and exact agreed amounts. Neither player nor the game server may redirect the other player's refund.
4. A deposit is `pending` until observed on-chain; wallet approval or transaction submission alone does not count as funded. The UI must show per-player states (`not started`, `pending`, `confirmed`) and the shared deadline.
5. Preparation begins only after both exact deposits are confirmed and the escrow state matches the accepted terms. The contract, not a browser timer or server-side flag, must enforce this gate.

### Timeout and safety behavior

- If the 2-minute deadline expires before both deposits are confirmed, the match is cancelled and combat never starts. Any deposit already confirmed becomes refundable only to its original participant; refund submission is permissionless, but the destination is fixed by the escrow terms.
- The refund transaction fee is paid by its submitter from separate wallet inputs; it must not silently reduce the locked amount returned to the player. Each depositor still pays the network fee for their own deposit transaction.
- A late deposit must not revive a cancelled match. The contract must reject it or make it immediately refundable under the same fixed-recipient rule.
- The server/UI may report chain observations, but cannot claim a deposit is final based only on wallet approval, a mempool response, or an in-memory state. Confirmation-depth and reorganization policy remain to be defined for each supported network.
- No operator-held keys or server custody are part of this design. Funds remain locked by a validator until a contract-authorized preparation transition or refund is possible.

### Still open for this phase

- Exact funds-in-play and guarantee values, and whether players select from fixed presets or a match is created with one fixed preset.
- The Cardano-specific acceptance/deposit transaction and datum/redeemer format, network confirmation policy, and maximum time allowance suitable for public-network block timing.
- Whether the initial 2-minute timeout remains sufficient once wallet prompts, transaction fees, and network confirmation are measured. Do not extend or shorten it without testing and updating the terms.

## Step 2 design: preparation and opponent equipment

The future funded mode's 2-minute preparation phase starts only after the contract-confirmed funding gate has been satisfied. The current test-only implementation starts this phase after matchmaking without a funding gate and must never be presented as a funded match. A wallet prompt or a server message must not satisfy that future gate.

### Required flow

1. Both players enter a preparation screen for the same `matchId`. Show the remaining server/contract-reported time and each player's own character preview plus the opponent's preview.
2. Reuse only the current allowlisted appearance loadout: body preset, head, torso, legs, and accessory. These selections are visual cosmetics only; do not call them owned items, combat equipment, or stat modifiers.
3. The local wardrobe is currently stored in browser `localStorage`. On joining this phase, the client submits only the versioned stable IDs; the match server validates each ID against the same catalog and becomes the source of truth for both clients. Render the opponent's server-accepted loadout read-only. Do not publish wallet addresses as part of appearance data.
4. A player may edit their own loadout until the authoritative deadline. Each accepted change updates both views during preparation. Reject changes from the opponent's seat, unknown slot/item IDs, malformed versions, and all changes after the deadline.
5. When the 2-minute deadline expires, freeze the last valid server-accepted loadout for each seat and enter the 1-minute countdown. Both clients receive the same frozen loadouts; reconnecting must restore the same phase, deadline, and selections rather than resetting the timer.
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

- **Both players confirm the same result:** pay the winner the funds-in-play amount according to the final contract terms and return both guarantees. Exact amounts and settlement fees remain open.
- **Cheating is established by a future tribunal:** use the cheater's guarantee to reimburse the reporting player for the tribunal cost, add compensation for that player's transaction fees, and send the remainder of that guarantee to the platform's future raffle/prize pool. This is an intended policy, not an implemented payout. The tribunal outcome, fee source, and behavior when the guarantee is insufficient remain open.
- **Neither player responds during judging:** declare a draw, deduct only the applicable fees from the guarantees, return the funds-in-play to each player, and return the remaining guarantees. Fee amounts, recipient, and execution cost are not yet defined.
- **A tribunal is requested:** keep escrow locked until a future tribunal process resolves it. The current tribunal button remains disabled; no tribunal request or real-fund deposit is enabled by this design.

## Equipment in the first presentation

The preparation design above reuses the existing visual wardrobe and its server-validated, frozen loadout. This is not owned inventory or combat-stat equipment; gameplay-affecting equipment remains out of scope until separately defined.

## Decisions still required before implementation with real funds

1. The funds-in-play and guarantee amounts; whether they are fixed or selected from a bounded set; and the exact terms both wallets accept/sign.
2. The timeout policy is drafted above (cancel, no combat, refund confirmed deposits to their original players, submitter pays the refund fee); validate its contract implementation and decide confirmation depth/reorganization handling before real funds.
3. Confirm the proposed full 2-minute preparation window (without early-ready advance), and define disconnect/leave behavior in every funded phase.
4. The unilateral judging timeout: what happens if exactly one player responds, and whether the earlier 15-minute non-response rule is replaced by the 10-minute judging limit.
5. Tribunal fee, who initially pays it, exact transaction-fee compensation, the raffle-pool destination, and insufficient-guarantee handling.
6. Tribunal outcomes when no cheating is established, the evidence is inconclusive, players report conflicting results, or the fight ends in a draw.
7. How a tribunal can establish cheating from verifiable match evidence. A Cardano validator cannot inspect an off-chain fight by itself; the evidence format, validator, and trust model must be designed and tested before escrow can safely settle.
8. Handling of chain reorganizations, late/invalid deposits, server outage, and submission of each refund or settlement transaction.

Until these are specified, this document records intent only. Do not describe the test mode as a real-money game or accept real funds.

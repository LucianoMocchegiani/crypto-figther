# Match-result records and possible batch validation

> Combat still runs off-chain. On-chain mode configures server-decided funding and settlement for Preprod, with local Yaci retained for development; Preprod end-to-end behavior has not been verified. The contract fixes payout destinations to the players and allows a full refund after timeout. There are no player claims or tribunal. This is an unaudited prototype: use tADA only, never real ADA or Mainnet.

## Goal

Keep casual fights off-chain and design a separate on-chain mode with funds in play. CIP-30 connection and its boundaries are described in [wallet.md](wallet.md).

The server computes the combat result and, for the MVP, is the authority that decides the winner; its worker then signs and submits the settlement transaction. The contract enforces amounts and destinations, not fairness of the result. The operator's key could be misused to favor a player; the MVP explicitly accepts this trust risk until a tribunal exists.

## Actors and components

- **Players:** guests and wallet-connected users share casual matchmaking; the test on-chain queue requires an authenticated testnet wallet.
- **Frontend:** separates modes, signs a CIP-30 challenge to enter on-chain rooms, presents the server result, and allows a refund request after timeout.
- **Game server:** validates the mode, authenticates the payment key before matchmaking, separates rooms, and rejects the same key taking both seats.
- **Cardano:** does not participate in the combat simulation. It holds the escrow and validates settlement/refund; it does not verify actions or whether the fight was fair.
- **Aiken/off-chain:** `on-chain/validators/match_escrow.ak` parameterizes an authorized settlement key and validates deadlines/payouts; `off-chain/src/match-escrow.ts` builds funding, server settlement, and permissionless refund transactions.

## Preprod on-chain mode and settlement

The lobby offers separate `onchain` rooms and only permits joining after connecting a testnet wallet and signing the challenge described in [wallet.md](wallet.md). Players deposit 3 ADA each; combat does not start until the server observes both deposits as confirmed. Casual play does not transmit identity or share this economic flow.

At the end of combat, the server attempts settlement through a worker using its dedicated wallet. The validator requires a signature from the key fixed in the script, pays only the two destinations in the datum, and returns guarantees in full. Anyone can refund both deposits after the deadline if the server does not settle. The key hash is public and must match between the worker and frontend build; the mnemonic stays secret on the server. There is no tribunal: the operator chooses the winner and the contract cannot verify that combat was fair.

## Proposed full validation (future stage)

1. Fix a match identifier, rules version, and deterministic initial state.
2. Play on the server over WebSocket; Cardano does not participate in each frame or move.
3. Submit a compact record of player intentions.
4. A validator replays the rules and derives the result. Implement this only if replay fits size/execution limits and a solution exists for detecting server omissions or alterations.
5. The phase and funds-in-play settlement design is recorded in [funds-in-play.md](funds-in-play.md); open decisions must be resolved before enabling Preprod deposits.

## Combat model

Candidate arena, actions, attacks, and tick resolution are separated into [combat-rules.md](combat-rules.md). That document is a design draft and must not be confused with the rules currently implemented in `game/combat`. Implemented local matchmaking is specified separately in [matchmaking.md](matchmaking.md).

## Invariants for future validation

1. Every declaration is bound to the correct match identifier and rules version.
2. Every intention belongs to an authorized player and appears in an allowed order/tick.
3. State is derived from the previous state by applying only the rules of the fixed version.
4. Reject unavailable actions, unmet cooldowns, out-of-bounds movement, and hits without valid intersections.
5. The result must exactly match the computed final state; a player's declaration cannot replace simulation.
6. A match can close at most once.

## Important trust boundary

A contract validating a log proves that **the submitted log** follows the rules; it does not by itself prove that the server included every real input or did not alter their order before submission. If the server can invent or omit inputs, replay alone cannot detect that manipulation.

For the first prototype, the server may be explicitly accepted as arbiter while on-chain replay feasibility is measured. Reducing that trust requires designing and testing input authentication/commitment and a dispute mechanism. Signing every action or publishing every batch also has costs and may reintroduce transactions; no solution is assumed here.

## Size and cost risk: lab hypothesis

An entire match in one transaction is a hypothesis, not a confirmed capability. A submitted redeemer/datum log and its replay cost are constrained by Cardano transaction size and execution budgets. The first experiment should measure progressively longer matches on devnet/Preprod and record bytes, execution units, fees, and build time.

Do not fragment combat or add a dispute protocol before measuring the smallest viable batch. If a real match does not fit or costs too much, revisit the log/state model and then evaluate fragments with committed intermediate states; that changes the protocol and must be specified before implementation.

## Out of scope for the first experiment

- One transaction per move/frame.
- Full cheat resistance without an input-authenticity/dispute protocol.
- NFTs with dynamic properties or external metadata used as source of truth.
- Competitive/persistent matchmaking, rankings, and token economy. Casual local matchmaking is implemented and documented in [matchmaking.md](matchmaking.md); it is outside this protocol.
- A tribunal or trustless result validation: the Preprod/Yaci escrow and settlement MVP is described in [funds-in-play.md](funds-in-play.md), but relies on the server's decision and does not prove combat fairness.

## Open questions for full validation

1. How is the log bound to players, and how are omitted/altered actions detected?
2. What is the smallest deterministic representation of initial state and each intention?
3. What match duration/size can be replayed, and what is the maximum acceptable validation cost?
4. What identity, authentication, and dispute mechanism are needed to trust declarations and inputs?

## Local lab simulation

`simulation/combat.mjs` is a deterministic local reference, not a normative rule set or validator. It uses 60 ticks/s (10,800 ticks) and a replay of button states per player/tick; it includes movement/jump, defense, KO/respawn, sword light/heavy variants (neutral/side/down, ground/air), and a two-hit light combo after confirming the first hit. `LAB` values are disposable hypotheses. It does not include other weapon profiles, projectiles, authenticated inputs, or on-chain settlement; state-by-state equivalence with Go is not yet tested.

## Lab plan

1. If server trust must be reduced, design input authenticity and dispute separately from the settlement MVP in `funds-in-play.md`.
2. Align a reference simulation with actual combat and add deterministic tests before moving rules to Aiken.
3. Measure replay size/cost with growing logs on Yaci; also measure fees and confirmation in Preprod.
4. Based on results, decide whether full-result validation is viable and define input authenticity, failure, and dispute rules.

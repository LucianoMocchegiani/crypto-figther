# Protocol specification

This folder holds the **specification** of crypto-fighter: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature. Add new ones next to the others and
  list them below.
- Protocol documents describe **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, mint), and protocol **invariants**. Feature documents describe their
  scope, runtime behavior, lifecycle, boundaries, and verification as applicable.
- Keep the spec in step with the code: a pull request that changes a validator
  updates its spec in the same change.
- Formal, machine-checked specifications belong to the formal-methods
  component, not here. This folder is the human-readable source of intent.

## Documents

- [`combat-protocol.md`](combat-protocol.md): casual play is off-chain; result declarations and combat-validation boundaries.
- [`funds-in-play.md`](funds-in-play.md): Preprod/Yaci escrow MVP with server-authorized settlement and permissionless timeout refund; no tribunal and not audited.
- [`ada-collateral-loans.md`](ada-collateral-loans.md): proposed stablecoin loans backed by ADA with permissionless liquidation rules and cosmetic NFT rewards; includes a local Aiken validator prototype and a separate local-only reference simulation, but no builders or Yaci integration.
- [`artifact-randomness.md`](artifact-randomness.md): specification for NFT artifact randomness with a signed future-block oracle; the ticket-to-request lifecycle, one-shot mint, attributes and provisional metadata are implemented, the artwork and combat values are not.
- [`artifact-visual-generation.md`](artifact-visual-generation.md): proposed 2D illustration + 3D low-poly pipeline for artifacts, derived from a `visualSeed`; catalog, manifest, off-chain storage and open decisions.
- [`combat-rules.md`](combat-rules.md): extracted draft for the proposed combat
  rules, arena, attacks, and tick resolution; not a claim about current runtime behavior.
- [`character-appearance.md`](character-appearance.md): body presets, equipment appearance, match presentation, and wallet trust boundaries.
- [`ui-ux.md`](ui-ux.md): proposed game hub navigation, equipment/inventory, upcoming views, help, activity, and accessibility.
- [`matchmaking.md`](matchmaking.md): implemented in-memory off-chain room allocation,
  shared by guest and locally connected wallet clients.
- [`wallet.md`](wallet.md): CIP-30 connection, on-chain-only declaration prototype, and trust boundaries.

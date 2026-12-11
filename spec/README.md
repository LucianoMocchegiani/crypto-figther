# Protocol specification

This folder holds the **specification** of crypto-fighter: what the protocol
does and why it is safe, written as plain text (Markdown) for people to read.
Nothing in it is executed or built.

Use it to design a change before writing validators, and to review changes
against: if the code and the spec disagree, one of them is wrong.

## Conventions

- One document per protocol or feature (e.g. `giftcard.md`). Add new ones next
  to it and list them below.
- Protocol documents describe **actors**, **assets**, **validators** (parameters,
  datum, redeemer, and the rules they enforce), **transactions** (inputs,
  outputs, mint), and protocol **invariants**. Feature documents describe their
  scope, runtime behavior, lifecycle, boundaries, and verification as applicable.
- Keep the spec in step with the code: a pull request that changes a validator
  updates its spec in the same change.
- Formal, machine-checked specifications belong to the formal-methods
  component, not here. This folder is the human-readable source of intent.

## Documents

- [`giftcard.md`](giftcard.md): the gift-card example protocol shipped with the
  generated project; it is still the implementation currently in the repository.
- [`combat-protocol.md`](combat-protocol.md): draft for independent result declarations
  and a possible later replay validator. The first experiment has no bets/escrow;
  no on-chain match protocol is implemented.
- [`combat-rules.md`](combat-rules.md): extracted draft for the proposed combat
  rules, arena, attacks, and tick resolution; not a claim about current runtime behavior.
- [`matchmaking.md`](matchmaking.md): implemented in-memory off-chain room allocation,
  shared by guest and locally connected wallet clients.
- [`wallet.md`](wallet.md): implemented CIP-30 browser connection and its trust boundaries; no on-chain match flow is enabled.

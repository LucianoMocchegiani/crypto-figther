# Verifiable weapon randomness protocol (draft)

> Design specification only. This document does not claim that weapon minting,
> commit-reveal, an oracle, or a Cardano block-proof verifier is implemented.

## Goal and security boundary

Generate one weapon NFT per request from two independently committed secrets and
an agreed future Cardano block value. Once the inputs are fixed, anyone can
recompute the seed and weapon attributes. The backend may relay transactions,
but must not choose or alter the inputs or attributes.

A signed block report from a configured oracle is the initial source for the
block value. Aiken can be required to verify the oracle's signature and the
request fields it signs; that alone does **not** prove the reported hash is the
canonical hash of the stated Cardano block. The first version therefore trusts
the configured oracle for truthful reporting. It is not fully trustless or
independent of that oracle. Replacing this assumption requires a Cardano block
proof verifiable by the validator, or a separately specified multi-oracle
threshold protocol.

## Actors

| Actor | Responsibility |
|---|---|
| Player | Requests an NFT, commits to a 32-byte secret, and may reveal it. |
| Platform wallet | Commits to an independently generated 32-byte secret and may reveal it. |
| Oracle | Signs a report for the request's fixed future block. |
| Validators | Enforce the request lifecycle, reveals/fallback, single mint, and configured oracle signature. |
| Relayer/backend | Builds and submits transactions; is not trusted to choose secrets, block data, or attributes. |

## Dedicated platform signing key

The platform uses a dedicated protocol signing key, separate from treasury/game
funds and from the oracle key. The validator authorizes its payment key hash (not
merely a wallet address) and each request fixes that key before the platform
commit; rotating the key applies only to new requests. Keep only transaction
fees in the associated wallet. A dedicated server-side signer submits commits
and automated reveals; its key must never be exposed to the browser or game
client. This is an operational boundary, not a restriction enforced on-chain: the
key can sign any transaction funded by its own wallet.

Generate each platform secret with a cryptographically secure random-number
generator and durably store it encrypted, indexed by request ID, before
submitting its commitment. A worker retrieves it and signs/retries the reveal
transaction before the deadline. If the secret or signing key is unavailable,
the existing fallback applies; an active request's authorized key cannot be
silently replaced. Losing the key before the platform commit is recorded means
the request cannot proceed and follows the missing-commit cancellation rule.

## Request and commitment

Each request has a unique 32-byte `request_id`, a fixed player recipient, a fixed
oracle public key (or immutable protocol configuration identifying it), and
protocol-defined deadlines. Creation binds the ID to a unique on-chain seed (for
example, a consumed seed UTxO or a one-shot request token) so duplicate active
requests cannot share an ID. The initial request state records the player's
commitment, platform signing key hash, target Cardano block height, deadlines,
fixed recipient, protocol/version identifier, oracle identity, and configured
deposits. The platform commitment is added by a state transition before the
commit deadline.
Both commitments must be fixed before either secret is revealed. A missing
platform commitment makes the request cancellable after that deadline and does
not permit minting.

Secrets are exactly 32 bytes generated independently with a cryptographically
secure random-number generator. The commitment is:

```text
commit(role, request_id, secret) = BLAKE2b-256(
  "crypto-fighter/weapon-commit/v1" || request_id || role || secret
)
```

`role` is one fixed byte (`0x00` player, `0x01` platform); domain tags use
ASCII, and all other fields have fixed lengths, so concatenation is unambiguous.
A commitment cannot be changed after it is recorded. Secrets must never be
reused across requests.

## Deadlines and future block

The request fixes the target block height and all deadlines before reveals.
The target height must be later than the reveal deadline by a protocol-defined
confirmation/safety margin. Both reveal transactions must be submitted, or the
reveal deadline must expire, before the target block is produced. This prevents
a participant from deciding whether to reveal after seeing the block value.

The oracle report is accepted only for the exact network, target height, and
request ID recorded in the request. It contains the block hash and a signature
covering at least:

```text
protocol_id || network_id || request_id || target_height || block_hash
```

The oracle identity is fixed before the request; a backend cannot substitute a
key or select a different block after observing a result. If the report is not
submitted by its deadline, the request can be cancelled and deposits resolved
under the configured cancellation rule. The target block or oracle cannot be
replaced for that request.

## Reveal and non-reveal behavior

Each participant may reveal their secret before the reveal deadline. The
validator checks its commitment against the request ID and participant role.
Invalid reveals are rejected. A valid reveal is immutable for that request.

At reveal close, define the 32-byte input for each participant as follows:

```text
player_input   = player_secret   if the player revealed;   otherwise player_commitment
platform_input = platform_secret if the platform revealed; otherwise platform_commitment
```

A missing reveal does not block generation and does not allow the other party
to replace the missing secret. The public commitment is used as that party's
input, and the future block remains an unpredictable input, subject to the
oracle trust limitation above. A non-revealing party forfeits the configured
non-reveal penalty. The penalty amount, deposit funding mechanism, and exact
payout destination are deployment parameters that must be fixed before
implementation; a request must not choose or change them after its commits.

## Deterministic seed and attributes

For a completed request, the seed is:

```text
seed = BLAKE2b-256(
  "crypto-fighter/weapon-seed/v1" || request_id ||
  player_input || platform_input || oracle_block_hash
)
```

All inputs are fixed-size byte strings. The domain tag and version prevent the
same bytes from being confused with another protocol or purpose. Attribute
algorithms, numeric ranges, probability tables, serialization, and test vectors
must be published and versioned before minting is enabled. Every implementation
must produce the same attributes for the same seed. Modulo reduction must not
silently introduce probability bias; use a specified unbiased mapping or
explicitly quantify and accept any bias.

The current draft intentionally does not define weapon rarity, type, damage,
speed, or effects tables; those are game-balance decisions and must be added
with deterministic test vectors before implementation.

## On-chain state and transactions

The request is represented by a unique state UTxO (or an equivalent on-chain
single-use state) carrying the request fields, commitments, reveal status, and
resolved/cancelled state. Each live transition consumes the prior state and
must produce exactly one valid successor; finalization and cancellation produce
none. Off-chain storage is not authoritative.

1. **Request/commit:** player creates request and player commitment; platform
   records its commitment before the commit deadline.
2. **Reveal:** either or both participants reveal before reveal close; each
   reveal is checked against its immutable commitment.
3. **Finalize and mint:** after reveal close and availability of the signed
   block report, a transaction consumes the request state, derives the agreed
   inputs, and mints exactly one weapon token to the fixed player recipient.
4. **Cancel:** if the platform commit is absent or the oracle report misses its
   deadline, the request can be cancelled under the precommitted refund and
   deposit rules. A cancelled request can never mint.

The minting policy must bind the weapon token name/policy to the unique request
and reject minting unless the corresponding request is consumed in a valid
finalization. A spent request cannot be reused, so it cannot authorize a second
mint. The finalization must bind the minted token to the fixed recipient and to
the deterministic attributes. The representation used to make attributes
verifiable by wallets/clients (for example, an on-chain datum/reference output
or a specified NFT metadata standard) remains an implementation decision; data
served only by the game backend is not independently verifiable.

## Invariants

1. A request's ID, recipient, commitments, deadlines, target height, oracle
   identity, and economic parameters cannot change after creation.
2. Each commitment is bound to one request and one participant role.
3. A reveal is accepted only if it matches that participant's commitment.
4. Missing reveals use the specified commitment fallback; they cannot stall
   finalization after the reveal deadline.
5. The target block is after reveal close; the oracle cannot change the target
   or identity for an existing request.
6. The seed and attributes are deterministic for the specified inputs and
   published algorithm version.
7. A request can be finalized and mint at most one weapon NFT, only to its
   fixed recipient; cancelled requests cannot mint.
8. Oracle signature verification proves only that the configured key signed
   the report. It does not prove the report is the canonical Cardano block hash.

## Required test vectors before implementation

Publish vectors covering: both reveals valid; player missing reveal; platform
missing reveal; both missing; invalid reveal; wrong request/role; wrong network,
height, or oracle signature; report timeout/cancellation; duplicate finalization;
wrong recipient; altered attributes; and identical seed/attributes across
independent implementations.

## Decisions required before implementation

- Select and operate the initial oracle; decide key rotation and outage response.
- Fix protocol deadlines, target-block safety margin, deposits, penalty amount,
  and penalty/refund destinations.
- Specify exact attribute tables, unbiased range mapping, token-name derivation,
  and the on-chain representation clients will verify.
- Confirm a validator-feasible way to verify the oracle signature and the chosen
  transaction state transitions against the project's Aiken/Cardano versions.
- Treat a trustless Cardano block proof or threshold-oracle design as a later
  protocol upgrade, not as a property of this signed-oracle draft.

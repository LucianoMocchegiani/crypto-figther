# Future-block artifact randomness (hackathon draft)

> Simplified for the hackathon: a future Cardano block hash is the only source
> of entropy. Player/platform commitments and reveals are deferred until after
> the hackathon. The ticket-to-request lifecycle and one-shot artifact-token mint
> are implemented; metadata and the oracle operator are not.

## Goal and trust boundary

Derive one reproducible artifact seed from an eligible, one-shot loan reward and a
fixed future Cardano block. The request ID binds the result to that reward; it is
not additional entropy. The backend may relay transactions, but must not decide
eligibility or alter the block input or generated attributes.

The lending contract records loan authenticity with a unique marker token. On
eligible closure it burns that marker and mints role-specific reward-ticket
tokens. A request consumes and burns exactly one ticket under the configured
lending reward policy; its `request_id` is the ticket asset name, so the ticket
cannot be used to create a second request. Request creation requires the current
ticket holder's signature and fixes their address as beneficiary. Finalization
also requires that beneficiary's signature and sends the one minted artifact token
to that same address. No backend eligibility claim is accepted.

A configured oracle reports and signs the block data. Aiken can verify the
signature and request fields, but cannot prove that the reported hash is the
canonical block hash or the first block at/after the target slot. The hackathon
version therefore trusts the configured oracle for truthful reporting; a signed
report is not a trustless block proof.

## Request and future block

The request policy burns the reward ticket and mints a unique request marker
under the configured artifact policy. Its inline datum fixes the 32-byte
`request_id` (the ticket name), beneficiary, official lending reward policy ID,
artifact policy ID, network, oracle key, target slot, target POSIX time, and report
deadline. The validity range must end at least 10 minutes before the fixed target
POSIX time. The target POSIX time is set to 30 minutes before the report deadline.

The oracle should report the first canonical block at the target slot or later;
if that slot has no block, use the first subsequent block. It waits for 10
subsequent blocks before reporting. The report must be submitted before the fixed
30-minute deadline. If it is not, anyone may cancel: the request marker is
burned, no artifact is minted, and the original reward ticket is forfeited (not
recoverable). The locked ADA reserve returns to the fixed beneficiary.

Aiken has no configured era-history lookup here, so the on-chain policy cannot
prove that `target_slot` corresponds to the future `target_time`; it only fixes
both values and enforces the POSIX validity window. The configured oracle must
refuse to sign if the target slot was not still in the future when the request
was created. This is a documented hackathon trust assumption.

The oracle signs this canonical byte sequence, without separators:

```text
ASCII("crypto-fighter/artifact-oracle/v1") || network_id[1] || request_id[32] ||
target_slot[8, unsigned big-endian] || block_slot[8, unsigned big-endian] ||
block_height[8, unsigned big-endian] || block_hash[32]
```

`network_id` is 0-15; public key and Ed25519 signature are 32 and 64 raw bytes.
Slots and height must fit unsigned 64-bit integers, and `block_slot` must be at
least `target_slot`. The encoding and signature verification helpers are in
`off-chain/src/artifact-oracle.ts` and `on-chain/lib/artifact_oracle.ak`. The
request minting policy matches each report to the request's fixed network, ID,
target slot, and configured oracle key. These helpers do not establish
canonicality or confirmations; those remain oracle responsibilities.

If no valid report arrives before the deadline, cancel without minting. Do not
choose another block for the same request. The on-chain lifecycle burns the
request marker and forfeits the consumed ticket on timeout.

## Seed

The future block hash is the only entropy source. Bind it to the unique request
and a versioned domain:

```text
seed = BLAKE2b-256(
  "crypto-fighter/artifact-seed/v1" || request_id[32] || block_hash[32]
)
```

This derivation is implemented in `off-chain/src/artifact-randomness.ts` and
`on-chain/lib/artifact_randomness.ak`, with a shared test vector. Both fields must
be exactly 32 bytes. Fairness depends on the future block and the trusted
oracle's report. The request ID and reward ticket are not extra randomness. A
participant able to create or abandon multiple eligible requests could shop for
outcomes; the reward ticket must be consumed once, and the target fixed before
the block exists. The minted shell NFT uses this 32-byte seed as its asset name,
so its identity is bound to the future block report even before attributes are
mapped.

## Provisional artifacts

This initial design is provisional. Attributes are deterministic from the seed;
the game/backend must not choose or alter them. Statistics and abilities do not
affect combat yet, but may do so later.

| Artifact | Possible forms | Statistics | Ability |
|---|---|---|---|
| Weapon | Axe, sword, dual daggers, spear, bow, hammer, staff, or wand | Attack, speed, and range | One offensive ability |
| Armor | Light armor, heavy armor, or cloth armor | Defense and speed | One defensive ability |
| Jewelry | Ring, necklace, or earring | None | One offensive buff |
| Wings/cape | Wings or cape | None | One defensive buff |

Each statistic has its own level 0-III: 0 means absent, and I, II, and III are
progressively stronger. Statistics are independent; there is no shared point
budget. Weapon range increases the attack hitbox size. Each artifact has at most
one ability, graded 0-III on the same scale as a statistic: 0 means absent, and
I, II, and III strengthen it. Abilities are grouped by tier and keyed by the
artifact form, so a bow never draws an axe ability, and
every name belongs to exactly one tier, so the tier is chosen by the same draw as
the ability; there is no separate tier roll and no promotion between tiers.

There is no rarity field or rarity tier: the statistic and ability tiers are the
only progression, and no separate rarity roll or bonus exists.

## Attribute derivation

Attributes are derived off-chain by `off-chain/src/artifact-attributes.ts`
(`deriveArtifactAttributes(seed)`), versioned by its domain string. Nothing
on-chain reads them, so the validators are unchanged: re-deriving the object from
the seed asset name is enough to verify a token's attributes.

```text
entropy = BLAKE2b-512("crypto-fighter/artifact-attributes/v1" || seed[32])
```

The 64 entropy bytes are consumed as 16-bit unsigned big-endian words, one draw
each, in this order: slot, form, each statistic of the slot, ability grade, and -
only when the grade is not 0 - the ability name within that grade. A draw is
`floor(word * total_weight / 65536)` walked over the candidate weights, so weights
need not divide 65536.

| Draw | Candidates | Weights |
|---|---|---|
| Slot | weapon, armor, jewelry, wings | the four slots are equally likely |
| Form | the slot's forms in the table above | equally likely |
| Statistic | level 0, I, II, III (per statistic, independently) | 15, 50, 28, 7 |
| Ability grade | 0 = absent, I, II, III | 15, 50, 28, 7 (same as a statistic) |
| Ability name | the abilities of the drawn form at that tier | equally likely |

The ability grade shares the statistic weights, so an artifact is as likely to
have no ability (15%) as a statistic is to be absent, and a tier III ability
(7%) is as rare as a level III statistic. Tiers are fixed per ability name: an
artifact never gets a lower- or higher-tier version of the same ability.

Ability names are still placeholders and may be renamed freely in the code, but
how many names each slot has per tier and every weight above are fixed by this
version. Combat values, metadata, and the final ability names remain open.
Minting must not use attributes until they are specified, versioned, and tested.

## Ability glossary (provisional)

Every ability name is unique across the whole catalogue, so a name identifies its
form and tier on its own. Tiers escalate: a tier II ability is the strengthened
form of a tier I idea and tier III is an emergency-scale effect. **No ability
changes combat today**; the effects below are the intent each name carries and
their values are still open.

| Form | Tier | Ability | What it does |
|---|---|---|---|
| axe | I | cleave | strike that also grazes a second adjacent enemy |
| axe | I | hew | heavier hit, more damage |
| axe | I | split | cuts through part of the target's armor |
| axe | II | rend | leaves a bleeding wound (damage over time) |
| axe | II | carve | ignores a larger share of defense |
| axe | II | sever | cuts the target's damage |
| axe | III | carnage | area hit around the swing |
| axe | III | executioner | heavy damage to an already wounded enemy |
| sword | I | slash | basic cut, slightly more damage |
| sword | I | lunge | thrust with longer reach |
| sword | I | feint | feint that raises your own evasion |
| sword | II | riposte | counterattack after evading |
| sword | II | cross-cut | chain of two cuts |
| sword | II | disarm | knocks the weapon away, lowering the enemy's attack |
| sword | III | bladestorm | spin that hits every enemy in reach |
| sword | III | thousand-cuts | rapid burst of many cuts |
| dual-daggers | I | flurry | several fast, weak hits |
| dual-daggers | I | stab | single higher-damage hit |
| dual-daggers | I | quickstep | short dash, raises evasion |
| dual-daggers | II | eviscerate | strong piercing strike |
| dual-daggers | II | venom-cut | poisons the target (damage over time) |
| dual-daggers | II | twin-fang | hits twice |
| dual-daggers | III | shadow-dance | evades and counterattacks in one motion |
| dual-daggers | III | death-mark | marks the target, extra damage on the next hit |
| spear | I | thrust | straight stab with extra reach |
| spear | I | pierce | goes through part of the armor |
| spear | I | jab | quick light poke |
| spear | II | impale | heavy strike that penetrates defense |
| spear | II | sweep | wide sweep that hits several enemies |
| spear | II | harpoon | pulls the enemy toward you |
| spear | III | skewer | big hit that ignores defense |
| spear | III | storm-of-spears | area rain of spears |
| bow | I | quick-shot | fast shot |
| bow | I | aimed-shot | slower, higher-damage shot |
| bow | I | pin | briefly immobilizes the target |
| bow | II | volley | several simultaneous projectiles |
| bow | II | piercing-shot | arrow passes through several enemies |
| bow | II | marksman | raises accuracy and critical chance |
| bow | III | rain-of-arrows | area barrage |
| bow | III | bullseye | guaranteed critical hit |
| hammer | I | smash | basic heavy blow |
| hammer | I | crush | breaks part of the armor |
| hammer | I | stagger | stuns briefly |
| hammer | II | shatter | heavily breaks defense |
| hammer | II | ground-slam | shockwave on the ground, hits in an area |
| hammer | II | overpower | more damage, pushes the enemy back |
| hammer | III | cataclysm | large area hit |
| hammer | III | earthbreaker | stuns every enemy in reach |
| staff | I | arcane-bolt | magic projectile |
| staff | I | flame-lash | fire whip that burns |
| staff | I | frost-jab | slows the target |
| staff | II | fireball | exploding area projectile |
| staff | II | chain-lightning | bolt that jumps between enemies |
| staff | II | frost-nova | freezes everything around you |
| staff | III | meteor | large delayed area hit |
| staff | III | arcane-storm | sustained magic storm in an area |
| wand | I | spark | quick low-damage zap |
| wand | I | hex | lowers one of the enemy's statistics |
| wand | I | blink | short teleport |
| wand | II | arcane-burst | close-range explosion |
| wand | II | curse | strong debuff |
| wand | II | polymorph | turns the enemy into a harmless form |
| wand | III | time-stop | freezes time for the enemy |
| wand | III | oblivion | very large single hit |
| light-armor | I | dodge | raises evasion chance |
| light-armor | I | deflect | reduces incoming damage |
| light-armor | I | step | raises movement speed |
| light-armor | II | evade | stronger evasion |
| light-armor | II | counterstep | evade and strike back |
| light-armor | II | acrobat | raises mobility |
| light-armor | III | phantom-step | one guaranteed evasion |
| light-armor | III | mirage | decoys that mislead the enemy |
| heavy-armor | I | bulwark | passive damage reduction |
| heavy-armor | I | thorns | returns damage to whoever hits you |
| heavy-armor | I | block | blocks one hit |
| heavy-armor | II | fortify | temporary defense boost |
| heavy-armor | II | barbs | stronger thorns |
| heavy-armor | II | ironclad | permanent defense while in combat |
| heavy-armor | III | bastion | large damage reduction |
| heavy-armor | III | unstoppable | immune to stuns |
| cloth-armor | I | barrier | small magic shield |
| cloth-armor | I | meditate | faster energy recovery |
| cloth-armor | I | channel | raises magic damage |
| cloth-armor | II | arcane-eye | raises magic accuracy and critical chance |
| cloth-armor | II | mana-flow | stronger energy recovery |
| cloth-armor | II | arcane-veil | reduces magic damage taken |
| cloth-armor | III | serenity | shield plus recovery |
| cloth-armor | III | ascendance | temporary magic boost |
| ring | I | haste | raises attack speed |
| ring | I | fury | raises damage |
| ring | I | focus | raises accuracy |
| ring | II | zeal | raises damage and speed |
| ring | II | frenzy | short offensive burst |
| ring | II | insight | raises critical chance |
| ring | III | overdrive | pushes every offensive stat for a while |
| ring | III | apotheosis | large temporary boost to everything |
| necklace | I | devotion | raises defense |
| necklace | I | resolve | resists stuns |
| necklace | I | clarity | lowers ability cost |
| necklace | II | steadfast | more defense, cannot be pushed back |
| necklace | II | clear-mind | immune to short debuffs |
| necklace | II | shield-of-faith | absorbing shield |
| necklace | III | eternal | survives one lethal hit at 1 life |
| necklace | III | unbreakable | large temporary shield |
| earring | I | attune | raises elemental power |
| earring | I | whisper | raises energy regeneration |
| earring | I | echo | repeats the last ability, weakened |
| earring | II | foresight | see the attack coming, raise evasion |
| earring | II | resonance | strengthens elemental effects |
| earring | II | read | anticipates the enemy's next move |
| earring | III | oracle | guarantees the next critical hit |
| earring | III | premonition | avoids one lethal blow |
| wings | I | ward | small barrier |
| wings | I | aegis | passive shield |
| wings | I | soar | raises mobility |
| wings | II | shielding | absorbing barrier |
| wings | II | windward | defense that depends on position |
| wings | II | skydance | evasion while moving |
| wings | III | tempest | barrier plus area push |
| wings | III | seraph | emergency shield |
| cape | I | billow | flapping cloth distracts, raises evasion |
| cape | I | sidestep | lateral dodge |
| cape | I | flourish | evasion while attacking |
| cape | II | cloak | brief invisibility |
| cape | II | gust | pushes the enemy away |
| cape | II | mislead | confuses the enemy |
| cape | III | whirlwind | area spin |
| cape | III | vanishing | disappears and repositions |

## On-chain lifecycle and remaining work

The lending reward policy accepts `ConsumeTicket(loan_id, role, beneficiary)` only
for the role-specific reward token, only when that beneficiary's UTxO supplies
the ticket, and only with their signature. The request policy burns that ticket,
fixes the request datum, and mints a one-shot request marker. Finalization burns
the marker and mints exactly one shell NFT named by the derived seed to the
fixed beneficiary after checking the configured oracle signature and deadline. The
beneficiary's signature is required. Timeout cancellation burns the marker and
returns the ADA reserve to the beneficiary; it does not restore the ticket.

Off-chain `LendingContract` exposes `createArtifactRequest`, `finalizeArtifactRequest`,
and `cancelArtifactRequest`; it needs `artifactOraclePublicKey` configured. The
minted token is currently a unique shell NFT: no attributes or CIP-25/CIP-68
metadata are attached, because the deterministic seed-to-attribute table and
metadata format are still open. Do not present it as a finished game item yet.

A trustless Cardano block proof, multiple oracles, and the player/platform
commitment-reveal fairness layer are explicitly deferred past the hackathon.
The oracle service and key management, slot/time cross-check, production policy
registration, ability names and combat values, metadata, and end-to-end devnet
tests remain to be done.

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

The game is a 1v1 platform fighter: there is no health bar (accumulated damage
raises knockback), stocks are lives, and `defense` is a universal evasion with a
cooldown. The glossary is written in that vocabulary - knockback, hitstun,
recovery, charge, aerial jumps - so no ability assumes multiple enemies, a
mana pool, critical hits, or an accuracy stat.

**How it looks** is the visual direction the ability is meant to have, written so
that art and the game client can be built from it. No art exists yet: the
renderer draws the fighter from fields (see
[character-appearance.md](character-appearance.md)) and there is no sprite,
particle system, or effect layer in the client. The column fixes the silhouette
and the read - the arc, the flash, the trail - so an ability stays recognisable
even when its numbers change.

| Form | Tier | Ability | What it does | How it looks |
|---|---|---|---|---|
| axe | I | cleave | wide arc that hits on both sides of you | wide horizontal arc, grey edge light on both sides |
| axe | I | hew | heavier hit, more damage | single heavy downward chop, dust puff at impact |
| axe | I | shove | pushes more knockback than damage | flat push with the haft, no slash trail, sharp recoil |
| axe | II | rend | deep hit that adds extra accumulated damage | deep overhead chop, jagged red-tinted edge streak |
| axe | II | carve | shorter recovery after a hit | quick slash, faint afterimage of the axe head |
| axe | II | split | longer reach on the heavy swing | over-extended swing, head stretched forward on a wind streak |
| axe | III | carnage | huge arc with big knockback | full-spin double arc, wide red crescent |
| axe | III | executioner | kills outright at high accumulated damage | axe raised, one beat of still frame, crushing vertical slam |
| sword | I | slash | basic cut, slight damage bonus | short diagonal cut, thin white line |
| sword | I | lunge | thrust with longer reach | step-in with a straight thrust, glint at the tip |
| sword | I | feint | feint that shortens your next startup | half-swing stopping mid-air with a faint shimmer |
| sword | II | riposte | extra damage right after evading | parry spark, then an instant counter cut |
| sword | II | cross-cut | the light-to-light combo window stays open longer | two crossing arcs forming an X |
| sword | II | press | landing a hit shortens your recovery | cut plus a small step-in, motion blur on the recovery |
| sword | III | bladestorm | full circle swing hitting both sides | spinning circle of blades, ring of arcs around the body |
| sword | III | thousand-cuts | rapid multi-hit chain | blur of rapid thin lines, blade barely visible |
| dual-daggers | I | flurry | several fast, weak hits | fast alternating slashes, left then right |
| dual-daggers | I | stab | single higher-damage hit | one forward jab with a small spark at the tip |
| dual-daggers | I | quickstep | short dash, shortens the evasion cooldown | short dash with a streaked afterimage |
| dual-daggers | II | eviscerate | strong piercing strike with high knockback | double-diagonal slash with a bright cross flash |
| dual-daggers | II | twin-fang | hits twice per input | two mirrored arcs, one per dagger |
| dual-daggers | II | slip | evades without spending the evasion cooldown | body leans and fades slightly mid-dodge |
| dual-daggers | III | shadow-dance | evade and counterattack in one motion | dark silhouette left behind, blades trailing shadow |
| dual-daggers | III | death-mark | next hit deals bonus knockback | thin red mark appears on the target before the strike |
| spear | I | thrust | straight stab with extra reach | straight line stab, long thin streak |
| spear | I | pierce | goes through part of the target's defense | thrust with a bright point poking through the target |
| spear | I | jab | very fast poke, low recovery | very short fast poke, tiny flash |
| spear | II | impale | heavy hit that launches straight up | deep thrust with a streak rising upward |
| spear | II | sweep | wide arc that hits both sides | wide horizontal sweep of the shaft, broad arc |
| spear | II | harpoon | pulls the target toward you | spear thrown out, a line snapping it back |
| spear | III | skewer | long reach, heavy knockback | long extended thrust with a heavy motion trail |
| spear | III | spike | a hit that drives the target downward | downward thrust into the ground, dust burst |
| bow | I | quick-shot | fast arrow | quick nock and release, small arrow streak |
| bow | I | aimed-shot | slower, heavier arrow | bow drawn longer, brighter arrow, thicker trail |
| bow | I | pin | briefly freezes the target in place | arrow sinking in with a small ring at the point |
| bow | II | volley | several arrows at once | three arrows fanning out at once |
| bow | II | piercing-shot | arrow that passes through | arrow with a bright line passing through the target |
| bow | II | draw | faster charge on the heavy shot | string glows while charging, arrow tip brightens |
| bow | III | kill-shot | massive knockback arrow | huge thick arrow trail, shockwave at the release |
| bow | III | gale-arrow | arrow that pushes regardless of damage | arrow wrapped in a white wind spiral |
| hammer | I | smash | basic heavy blow | overhead slam with a wide dust ring at impact |
| hammer | I | crush | breaks part of the target's defense | hammer lands and cracks the ground line under it |
| hammer | I | stagger | extends hitstun briefly | star burst flash at contact |
| hammer | II | shatter | heavily extends hitstun | impact with flying fragments and a sharp flash |
| hammer | II | ground-slam | shockwave in an area | hammer into the floor, shockwave ring spreading out |
| hammer | II | overpower | more damage, more knockback | wide swing with a heavy wind trail |
| hammer | III | cataclysm | large area hit with high knockback | crash with a large expanding ring of dust |
| hammer | III | earthbreaker | stuns a target on the ground | ground fissure spreading out from the impact |
| staff | I | arcane-bolt | magic projectile | small glowing orb shot forward |
| staff | I | flame-lash | fire whip that burns for a few ticks | whip of fire swinging in an arc, embers |
| staff | I | frost-jab | slows the target | icy spike thrust with a small frost puff |
| staff | II | fireball | exploding area projectile | bright sphere flying with a burning trail |
| staff | II | shock-bolt | bolt that bounces once | sparking bolt that jumps to a second point |
| staff | II | frost-nova | freezes everything around you | ring of frost expanding around the caster |
| staff | III | meteor | large delayed area hit | glowing rock falling from above with a fire trail |
| staff | III | arcane-storm | sustained storm in an area | swirling column of energy around a point |
| wand | I | spark | quick low-damage zap | tiny flicker at the tip, small zap line |
| wand | I | hex | slows the target's movement | purple mote drifting to the target, dim glow |
| wand | I | blink | short teleport | body dissolves into a short flash and reappears |
| wand | II | arcane-burst | close-range explosion | tight flash ring bursting out of the wand |
| wand | II | curse | strong debuff on damage or speed | dark swirl wrapping the target |
| wand | II | silence | the target cannot attack for a moment | mute mark over the target, its energy fades |
| wand | III | time-stop | freezes the enemy for a moment | everything freezes with a pale blue tint |
| wand | III | oblivion | very large single hit | concentrated dot of light, then one large flash |
| light-armor | I | dodge | shortens the evasion cooldown | quick lean with a pale streak |
| light-armor | I | deflect | reduces incoming damage | small ring flash at the point of impact |
| light-armor | I | step | raises movement speed | faint foot dust, body slightly blurred |
| light-armor | II | evade | evasion grants longer invulnerability | translucent body during the evasion |
| light-armor | II | counterstep | evade and strike back | dodge trail followed by an immediate slash arc |
| light-armor | II | acrobat | better air control and one more air jump | small air puff, mid-air flip |
| light-armor | III | phantom-step | one guaranteed evasion, air jump restored | ghost afterimage left behind while evading |
| light-armor | III | mirage | decoys that mislead the enemy | two faint copies standing at the sides |
| heavy-armor | I | bulwark | passive damage reduction | thin armored outline flashes when hit |
| heavy-armor | I | thorns | returns damage to whoever hits you | small spikes popping at the moment of impact |
| heavy-armor | I | block | blocks one hit | shield-shaped flash in front of the body |
| heavy-armor | II | fortify | temporary damage reduction | steady metal shimmer over the armor |
| heavy-armor | II | barbs | stronger thorns | longer spikes glowing dimly on impact |
| heavy-armor | II | ironclad | damage reduction while in combat | metal plate glow while in combat |
| heavy-armor | III | bastion | large damage reduction | thick glowing outline, hits visually dampened |
| heavy-armor | III | unstoppable | immune to hitstun | body locked in place, shockwave on each hit |
| cloth-armor | I | barrier | small shield that absorbs damage | faint translucent bubble around the body |
| cloth-armor | I | meditate | faster recovery from hitstun | breathing ring pulsing, body settles |
| cloth-armor | I | channel | raises ability damage | pulsing glow at the hands |
| cloth-armor | II | spell-charge | faster ability cooldown | runes lighting the trim and fading |
| cloth-armor | II | mana-flow | stronger energy recovery | soft stream of light rising upward |
| cloth-armor | II | arcane-veil | reduces magic damage taken | shimmering film wrapping the body |
| cloth-armor | III | serenity | shield plus recovery | bubble plus a warm glowing ring |
| cloth-armor | III | ascendance | temporary boost to all your statistics | rising light column around the fighter |
| ring | I | haste | raises attack speed, shorter recovery | small trailing sparks around the hand |
| ring | I | fury | raises damage | red glow at the fist while attacking |
| ring | I | focus | shortens attack startup | bright glint at the ring before the swing |
| ring | II | zeal | raises damage and speed | red sparks plus a faster afterimage |
| ring | II | frenzy | offensive burst after landing a hit | crimson aura flaring after a hit |
| ring | II | momentum | extra knockback for a short time after moving | streak behind the body while moving |
| ring | III | overdrive | pushes every offensive stat for a while | constant glowing aura around the fighter |
| ring | III | apotheosis | large temporary boost to everything | full-body radiance, brighter outline |
| necklace | I | devotion | raises defense | small glow at the chest, hits look softer |
| necklace | I | resolve | resists hitstun | dull shimmer while stunned |
| necklace | I | clarity | lowers ability cooldown | pendant briefly brightens |
| necklace | II | steadfast | more defense, harder to push back | steady light on the chest, body planted |
| necklace | II | anchor | immune to being pulled or moved by hits | chains of light holding the body down |
| necklace | II | shield-of-faith | absorbing shield | golden ring in front of the chest |
| necklace | III | eternal | survives one lethal hit | bright flash as the body survives the blow |
| necklace | III | unbreakable | large temporary shield | thick glowing shell around the fighter |
| earring | I | attune | raises elemental power | earring glows with a coloured mote |
| earring | I | whisper | raises energy regeneration | faint ripples near the ear |
| earring | I | echo | repeats the last ability, weakened | small copy of the previous effect repeating |
| earring | II | foresight | sees the attack coming, raises evasion | pale outline ahead of the body |
| earring | II | resonance | strengthens elemental effects | earring pulsing in a matching colour |
| earring | II | read | anticipates the enemy's next move | brief marker over the target |
| earring | III | oracle | makes the next hit a big one | bright point glowing just before the hit |
| earring | III | premonition | avoids one lethal blow | shield flash that blocks the blow |
| wings | I | ward | small barrier | small dotted bubble |
| wings | I | aegis | passive shield | faint shimmer along the wings |
| wings | I | soar | raises mobility | feathers drifting, body lighter |
| wings | II | shielding | absorbing barrier | solid translucent shell |
| wings | II | windward | defense that depends on position | wind lines blowing past the wings |
| wings | II | skydance | evasion while moving | sweeping trail while moving |
| wings | III | tempest | barrier plus area push | wings flared, storm ring pushing outward |
| wings | III | seraph | emergency shield | bright halo bubble appearing in an emergency |
| cape | I | billow | flapping cloth distracts, raises evasion | cape fluttering wide |
| cape | I | sidestep | lateral dodge | short dash with cloth trailing |
| cape | I | flourish | evasion while attacking | cape sweeping around the start of the attack |
| cape | II | cloak | brief invisibility | cape wraps the body, body fades out |
| cape | II | gust | pushes the enemy away | puff of wind pushing the enemy back |
| cape | II | feint-step | a fake move into a dodge | fake step with a cloth trail, then the dodge |
| cape | III | whirlwind | area spin | cape spinning in a full circle |
| cape | III | vanishing | disappears and repositions | puff where the body was, then reappearing |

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
minted token is a unique NFT whose CIP-25 metadata carries the display
attributes derived from the seed (label 721, `artifactNftMetadata`), plus a
placeholder `image`, `mediaType` and `imageHash`; nothing on-chain reads the
attributes. Combat values and the real artwork are still open — see
`artifact-visual-generation.md` for the pipeline that defines them. Do not
present it as a finished game item yet.

A trustless Cardano block proof, multiple oracles, and the player/platform
commitment-reveal fairness layer are explicitly deferred past the hackathon.

## Oracle service

`off-chain/src/artifact-oracle-service.ts` builds and signs the report:
`oraclePublicKey(seed)` derives the Ed25519 key the artifact policy is
parameterized with; `firstBlockAtOrAfter(provider, targetSlot)` returns the
first block at that slot (`blocks/slot/{n}`); when the slot produced none (the
common case on a public network) it walks back from the tip
(`blocks/{hash}/previous`, 20 blocks per request) to the first block at or after
the target slot; `pickOracleReport` applies
the reporting policy (slot at or after the target, at least 10 subsequent
blocks); `signArtifactOracleReport` signs with the same canonical encoding Aiken
verifies.

`off-chain/src/artifact-oracle-server.ts` (`npm run start:oracle`, port 8091,
`ARTIFACT_ORACLE_SEED` required, no wallet) exposes
`GET /report/{requestId}?address={requestAddress}`. It finds the request UTxO
on that address, decodes the datum, resolves the block, and returns
`{ready, report}`; it never submits, because the beneficiary still signs the
finalize transaction. `GET /healthz` returns the derived public key.

`off-chain/src/artifact-cli.ts` (`npm run start:artifact`) drives the whole
cycle from the terminal, so the request is no longer unreachable code. It
builds with the same `LendingContract` builders and only adds the wallet,
signing and submission: `price` (publishes a `PriceDatum` UTxO from the Kraken
adapter, signed by the publisher wallet), `offer <principal> <repayment>
<days>`, `open <offerRef> <collateral> <priceRef>` (borrower and publisher
sign, as the lending validator requires), `repay <loanRef> <amount>` (the full
repayment mints the reward tickets), `request <loanId> <borrower|lender>
<minutesAhead>` (consumes the ticket, derives the target slot from the slot
clock), `finalize` (asks the oracle for the signed report and mints the
artifact) and `cancel`. Config comes from the same environment
(`LENDING_STABLE_UNIT`, `LENDING_PUBLISHER_ADDRESS`, the Settings deployment
fields, `ARTIFACT_ORACLE_SEED`, plus `PUBLISHER_MNEMONIC` for the price and
open signatures).

Still to do: server-side key management (the seed is a plain env var), the
slot/time cross-check, production policy registration, ability names and
combat values, metadata, and end-to-end devnet tests. The oracle is still a
trusted reporter: it answers with a signed report, not a block proof.

# Combat rules: V0 proposal

> Design document; it does not yet describe normative rules or the entire prototype implementation. It preserves the original proposals for the combat model, arena, and actions.

## Combat model: first experiment proposal

- Each tick, the client sends `move` (-1/0/1) and logical button states (`jump`, `down`, `light`, `heavy`, `defense`). The server detects presses by comparing consecutive states, assigns the tick, and is authoritative; clients do not send coordinates, damage, or resolved hits.
- Simulation uses ticks and discretized integer coordinates; movement updates units per tick, not by teleporting between cells. The frontend interpolates server states and adjusts the camera vertically to keep both characters and the arena visible; this does not alter combat rules or boundaries.
- First original arena, inspired by Brawlhalla: a main platform and an upper one-way platform. Include jumping, movement and attacks in the air, plus falling and recovery. `down` crouches; with `light` it selects a downward attack.
- The first playable version implements sword only, with a short two-light combo and no projectiles. `light` starts one attack per press; if it connects, a new press within the next five ticks may cancel recovery and perform one second light that launches the opponent upward. A miss does not enable continuation, the second hit does not open another, and holding the button does not repeat or buffer attacks. Down takes priority; horizontal movement selects side; no direction selects neutral.
- `heavy` starts charging on press and executes on release, up to 60 ticks. Direction and grounded/airborne state are sampled on release. This is an original mechanic, not the same attack system as Brawlhalla.
- Every hit defines startup, active, recovery, hitbox, and damage. The server resolves deterministic hitboxes; heavy charge scales damage and knockback; combat values remain provisional.
- Base movement belongs to the character in this first version; weapons alter attack profiles, not movement speed. Current base horizontal speed is 225 units per tick (formerly 240), a slight provisional adjustment; any future locomotion modifier must be explicit and versioned.
- Candidate initial profiles: bow, one-handed sword, two-handed hammer, two-handed axe, and katars (dual daggers). These are original archetypes inspired by Brawlhalla, not copies of its weapons/stats.
- `defense` is universal across weapons, with an evasive behavior inspired by Brawlhalla's dodge. Activating it cancels the current attack/charge and hitstun; during the brief evasion it grants movement and invulnerability. In air, the character stays airborne—no landing or teleport—and regains available air jumps. It can act again after evasion; defense enters cooldown, which is not reset by activation. Landing also restores jumps. Restoring jumps through defense is an original rule; durations/conditions need calibration.
- State and rules must be deterministic and expressible with integer/fixed-point arithmetic: speeds, stage limits, cooldowns, hitboxes, accumulated damage, knockback, stocks, and tie/match-end resolution.
- Combat rule/version and weapon profile must be verifiably identified. Do not assume the contract can trust metadata hosted off Cardano.
- An NFT can identify or enable a weapon profile; by itself it does not prove that an input is valid or a hit occurred.

### V0 arena: original arena inspired by Brawlhalla

The arena is original: a flat main platform and a narrow, one-way upper platform. It uses abstract integer coordinates; no maps, measurements, or physics are copied. [Inspiration: Brawlhaven](https://brawlhalla.wiki.gg/wiki/Brawlhaven).

- The stage is 2D, symmetric, with no side walls. The main platform is solid; the upper platform can be passed upward through and supports a character falling onto it.
- The server simulates gravity and jumping per tick. A character can jump once from the ground and once more in the air; landing restores both. Aerial defense restores the air jump but not its own cooldown. Horizontal air control is allowed and holding `down` accelerates falling; wall jumps are out of V0. Jumping does not teleport, the upper platform is pass-through from below, and leaving the supporting platform starts a fall.
- Leaving the platform is not an immediate elimination: recovery is possible while inside the combat zone. Crossing the lower or side blast zone counts as a KO and consumes a stock.
- Each player starts with 3 stocks. If stocks remain after a KO, the player respawns in their assigned zone, accumulated damage resets, and a temporary invulnerability window begins. Its duration needs calibration and is part of the rules version.
- At match start, left/right zones are randomly assigned to players; assignment is fixed in the initial state and retained on respawn. Verifiable randomness is pending.
- Match duration is three minutes. When time expires, the player with more stocks wins; if tied, lower accumulated damage wins; if still tied, the match is a draw.
- If both players lose their last stock on the same tick, the match is a draw; if they still have stocks, both respawn and combat continues.
- Attacks may be performed on ground or in air as defined by each move. Players can move horizontally in the air to return to the platform.
- The stage, platforms, blast zones, respawn zones, and initial side assignment belong to the rules version fixed before escrow. Proposed coordinates describe abstract game geometry, not screen pixels.

Candidate first-test geometry (integer units; adjustable during calibration): main platform `x=[-6, 6]` at `y=0`; upper one-way platform `x=[-1, 1]` at `y=2`; blast zone when the character's center crosses `y=-10` or `x<-10` / `x>10`. Respawn zones are `(-3,0)` and `(3,0)`; initial random assignment maps one player to each and persists through respawns. Character/hitbox width and landing tolerance are defined in the simulation.

#### Accumulated damage, stocks, and KO

In Brawlhalla, accumulated damage is not a health bar that decreases: it rises when hit, and higher damage increases launch distance. **Stocks** are lives. In this prototype, each player starts with 3; `damage` and `stocks` are separate values. Each hit adds damage and computes knockback deterministically from victim damage and attack force. A KO occurs on leaving the blast zone and consumes a stock. If stocks remain, the character respawns in the assigned zone with reset damage and temporary invulnerability. If both lose their last stock on the same tick, the match is a draw; otherwise each loses a stock and the match continues. Knockback formula/limits and invulnerability duration need calibration.

References: [Attacks — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Attacks) describes knockback increasing with damage; [Stock — Official Brawlhalla Wiki](https://brawlhalla.wiki.gg/wiki/Stock) describes stock/lives and respawn.

### Candidate profiles and moves

The first playable version implements sword, with grounded/air neutral/side/down light and heavy variants, the two-hit light combo, and common defense. The other four profiles, their combos, projectiles, and NFT abilities are out of scope.

Each sword attack can hit at most once per press. If the first light connects, a new press within five ticks cancels recovery and enables one follow-up light; missing, letting the window expire, or the attacker using defense closes the opportunity. The opponent may evade with available defense. The second light does not open another follow-up. Inputs are not buffered. Numeric parameters and hitboxes below are initial lab values, not final balance.

| Weapon | Neutral light | Side light | Down light | Charged heavy |
|---|---|---|---|---|
| Bow | Straight medium-range arrow. | Short character advance and shot. | Downward arrow. | Slower, longer/harder-hitting shot based on charge. |
| Sword | See proposed V0 profile below. | See proposed V0 profile below. | See proposed V0 profile below. | See proposed V0 profile below. |
| Hammer | Vertical overhead strike. | Slow, wide forward sweep. | Low strike with long recovery. | Slow, wide-area high-knockback hit. |
| Axe | Medium-range vertical cut. | Wide horizontal sweep. | Low sweep. | Wide cut with more reach/impact by charge. |
| Katars (dual daggers) | Short, fast hit. | Advancing hit with follow-up. | Fast low sweep. | Short-range, high-commitment lunge. |

#### Implemented V0 profile: sword

Sword has variants by direction and state (ground/air); frames/hitboxes are not copied from Brawlhalla. At attack start, orientation is captured: horizontal movement indicates facing direction; with no movement, current facing is retained. `down` has priority when choosing the variant, even with horizontal movement.

| Input | Ground | Air |
|---|---|---|
| `light` neutral | Diagonal upward slash. | Close circular slash. |
| `light` side | Longer-range horizontal slash. | Medium-range forward slash. |
| `light` down | Low sweep. | Downward slash. |
| `heavy` neutral | Committed vertical slash. | Wide spin. |
| `heavy` side | Forward lunge/slash. | Committed forward slash. |
| `heavy` down | Wide ground-level sweep. | Downward strike. |

Hitboxes are relative to attacker center: `dx = (target x - attacker x) × captured orientation`, `dy = target y - attacker y`; bounds are inclusive and in integer simulation units.

| Variant | `dx` min | `dx` max | `dy` min | `dy` max |
|---|---:|---:|---:|---:|
| `light` neutral, ground | 0 | 1,050 | -250 | 1,000 |
| `light` neutral, air | -800 | 800 | -800 | 800 |
| `light` side, ground | 0 | 1,300 | -350 | 350 |
| `light` side, air | 0 | 1,100 | -500 | 500 |
| `light` down, ground | -500 | 500 | -400 | 150 |
| `light` down, air | 0 | 850 | -1,000 | 0 |
| `heavy` neutral, ground | 0 | 1,200 | -250 | 1,400 |
| `heavy` neutral, air | -1,050 | 1,050 | -1,050 | 1,050 |
| `heavy` side, ground | 0 | 1,600 | -450 | 450 |
| `heavy` side, air | 0 | 1,350 | -650 | 650 |
| `heavy` down, ground | -750 | 750 | -700 | 200 |
| `heavy` down, air | 0 | 1,000 | -1,400 | 0 |

Light attacks use startup/active/recovery of 3/2/5 ticks; heavy attacks use 6/2/10. Light damage is 10. `heavy` captures direction and state on release; charge is capped at 60 ticks. Damage is `14 + floor(charge / 12)`. Light horizontal knockback is `orientation × (20 + victim accumulated damage after hit × 5)`; heavy uses `orientation × (300 + charge × 8 + victim accumulated damage after hit × 5)`. At initial damage a light hit produces a short launch, an uncharged heavy already pushes substantially, and maximum charge adds 480 force units. More accumulated damage increases the launch of both. There is no health bar: accumulated damage represents vulnerability. Variable force by damage/charge is inspired by Brawlhalla, but these formulas/values are original, provisional, and need gameplay calibration.

V0 combo is light→light only: after confirming the first hit, a new press within five ticks cancels recovery; the second hit ends the chain and launches the opponent upward at initial vertical speed `jumpSpeed` (300), twice the normal hit impulse (150). The attacker may cancel the opportunity with defense; the opponent can avoid the follow-up if defense is available.

Inspiration: [sword moves](https://brawlhalla-archive.fandom.com/wiki/Sword) and [combo examples](https://www.bluestacks.com/blog/game-guides/brawlhalla/bh-combos-guide-en.html). These are not normative values for this game.

`defense` is common to all weapons and defined as a dodge-like evasion, not a weapon-specific move.

The bow and projectiles are out of this first version; they require additional state for position, travel, collision, and expiration. Bow, hammer, axe, and katars remain future proposals, not implemented moves.

### Attack and stun timing

- **Startup:** ticks from attack start until its hitbox can connect.
- **Active:** ticks during which the hitbox can connect.
- **Recovery:** ticks after the active phase when the attacker cannot yet start certain actions; allowed cancels are explicit move rules.
- **Hitstun:** ticks during which the hit player's control is limited. Each attack defines its duration; accumulated damage affects knockback, not hitstun by itself.

### Provisional per-tick resolution order

Both players are resolved together each tick so internal order does not favor either:

1. Apply both players' inputs.
2. Resolve valid defense first: cancel attack/charge/combo and hitstun, start evasion, restore air jumps, and do not reset defense cooldown. Evasion can avoid hits this tick.
3. Start other valid actions, including jumps and attacks.
4. Update movement, gravity, and displacement.
5. Resolve landing/platforms; landing restores jumps.
6. Detect all active attacks hitting either player's positions.
7. Group simultaneous hits and apply damage, hitstun, and knockback. These movement effects apply starting next tick.
8. Check KO/respawn, then time limit and result.

This is the provisional order implemented in the lab. Exact startup/active/recovery, hitstun, cooldown, and evasion durations still need calibration/versioning before match validation.

### Input rules for sword V0

- The server processes button state per tick and detects a press if the button was released on the previous tick. Holding `light` does not repeat or buffer attacks.
- On `light` and when `heavy` is released, `down` selects down; otherwise nonzero `move` selects side; otherwise neutral. Orientation is captured as `move` if nonzero or current `facing` otherwise. Ground/air state is captured at attack start.
- `heavy press` starts charging and `heavy release` executes, capped at 60 ticks. A hit received or defense activation cancels the charge.
- `defense press` activates universal evasion, cancels attack/charge and hitstun, and enters cooldown. In air it restores the air jump without landing or resetting cooldown; brief evasion grants movement and invulnerability. It does not clear damage or stocks.

Simulation uses fixed-precision integer coordinates, not board cells: movement and hitboxes can occupy fractions represented as scaled integers. Ticks determine time; frontend interpolates states for animation. Scale, tick duration, speed, and arena limits still need calibration.

### Design reference: Brawlhalla

Brawlhalla organizes light attacks by weapon and direction; heavy/signature attacks depend on character/weapon and can charge while holding the button. Dodge is a general mechanic. These are references, not copied values or exact catalog: [Attacks](https://brawlhalla.wiki.gg/wiki/Attacks), [Weapons](https://brawlhalla.wiki.gg/wiki/Weapons). Our weapon model without characters/legends and charge effects are original adaptations; defense is a shared dodge-inspired evasion.

**Pending lab validation:** calibrate the sword profile and its interaction with defense/recovery; establish full Go/JS equivalence; then consider the four remaining profiles and bow.

**Scope risk:** this first pass covers 12 sword variants, a two-hit light combo, and common defense; the other 16 moves across four remaining weapons, longer combos, and projectiles are deferred. Current values are for testing, not final balance or match validation.

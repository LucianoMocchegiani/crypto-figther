# Artifact visual generation

Status: **proposal**. Only the placeholder SVG described in *Current state* is
implemented. No 2D illustration, no 3D model, no visual catalog, and no
external image store exist yet. This document defines the target architecture
so the work can be done incrementally, and records the decisions that are
still open.

## Goal

Give each artifact NFT two coherent visual representations, both derived from
its `artifactId`:

| surface | representation | audience |
|---|---|---|
| NFT / inventory | detailed 2D illustration, transparent background, dark-fantasy RPG collectible | wallet, marketplace, inventory grid |
| combat | simplified low-poly 3D model, current game style, fits the existing rig | arena renderer |

Both must read as the same object: same silhouette, material, colour, runes
and ornamentation.

## Non-goals

- No change to Aiken validators, the randomness protocol (`artifact-randomness.md`),
  the rarity/statistics/ability rules, or combat rules (`combat-rules.md`).
- Appearance never changes gameplay: no effect on statistics, rarity, ability
  names or tiers, hitboxes, hurtboxes, collision volumes, functional
  dimensions, movement parameters, or animation timing. The combat simulation
  stays authoritative and client-rendered visuals stay cosmetic.
- No wallet-gated ownership check is introduced by this document; that trust
  boundary remains as described in `character-appearance.md`.
- Do not assume Plutus can read or verify CIP-25 metadata. Validators cannot
  see transaction metadata; anything the chain must enforce belongs in a datum,
  and this proposal requires no on-chain enforcement at all.

## Current state (implemented)

- `off-chain/src/artifact-attributes.ts`
  - `deriveArtifactAttributes(seed)` — slot, form, statistics, ability, from
    `BLAKE2b-512("crypto-fighter/artifact-attributes/v1" || seed[32])`.
  - `artifactArt(attributes)` — a deterministic geometric SVG (243–766 bytes
    depending on statistics) built only from the attributes: a silhouette per
    slot, a bar per statistic, pips for the ability tier.
  - `artifactNftMetadata(attributes)` — the CIP-25 label 721 entry written to
    the auxiliary data of the `finalize` transaction: `name`, `description`,
    `mediaType`, `image`, `imageHash`, `attributes`.
- The image is today **embedded in the metadata** as a
  `data:image/svg+xml;base64,` URI, split into a list of strings of at most
  64 bytes each (the ledger's per-text metadata limit), with
  `imageHash = sha256(svg)`. It is immutable once the `finalize` transaction
  is mined. This is a placeholder, chosen because the file is tiny.
- `web/src/visuals/*` holds the wardrobe catalog (`WARDROBE` in
  `appearance.js`) and the low-poly fighter (`fighter.js`). It has **no**
  artifact representation: the weapon slot supports a single free-catalog item
  (`sunblade`), shown by toggling `relicBlade`.
- `game/combat/combat.go` and `game/server` contain no artifact or weapon-stat
  logic.

## Contradictions found in the existing documentation

These are recorded rather than silently resolved:

1. **`artifact-randomness.md` §"On-chain lifecycle and remaining work"** still
   says the entry "has no `image`" and that metadata is not implemented. The
   code now writes `image`, `mediaType` and `imageHash`. The stale sentence is
   corrected in the same change as this document; the intent ("artwork is
   still open") stands.
2. **`spec/README.md`** describes `artifact-randomness.md` as "attributes and
   metadata are not implemented". Attributes and the provisional metadata are
   implemented; the artwork is not.
3. **Weapon families.** `ARTIFACT_FORMS.weapon` has **eight** forms
   (`axe, sword, dual-daggers, spear, bow, hammer, staff, wand`). This
   document's brief lists **six** families (Axe, Sword, Dual Daggers, Spear,
   Bow, Hammer). Staff and wand exist in the derivation and in the ability
   tables, so either they get families too or the form list must shrink —
   **open decision D1**.
4. **Ownership vs appearance.** `character-appearance.md` states the wardrobe
   is a free allowlisted catalog and does not verify NFT ownership. An
   on-chain artifact shown in the inventory would be the first
   ownership-verified visual; it must not be described as NFT-owned until a
   server-side check exists (see that document's trust boundary).
5. **`artifact-randomness.md` §"Ability glossary"** ties each ability to a
   visual effect in combat. Those effects are intent only and nobody implements
   them; the visual pipeline defined here must not be read as implementing
   them.

## Architecture

### Two renderers, one identity

```
seed ──► attributes (gameplay, unchanged)  ──► CIP-25 attributes field
  │
  └────► visualSeed ──► visualTraits ──► visualManifest ──► 2D illustration
                                                └────────► 3D low-poly model
```

- **Gameplay attributes** (`artifact-attributes.ts`) are the only source of
  statistics and ability. They are not part of the visual pipeline's input
  except through `visualSeed`, and the visual pipeline may not read them.
- **Visual attributes** (palette, material, rune motif, ornamentation) are
  derived independently and are never displayed as, or parsed into,
  statistics.

### `visualSeed`

A domain-separated derivation from the artifact seed, versioned on its own so
a visual change never invalidates gameplay attributes (and vice versa):

```text
visualSeed = BLAKE2b-256(
  "crypto-fighter/artifact-visual/v1" || seed[32]
)
```

`seed` is the 32-byte artifact seed already used as the NFT asset name (see
`artifact-randomness.md` §Seed). `visualSeed` is 32 bytes and hex-encoded
wherever it is serialized. Bumping the domain string (`v1` → `v2`) is a new
visual generation and produces a different manifest for the same artifact;
consumers must treat a manifest's generator version as part of its identity.

### `visualTraits`

Derived from `visualSeed` with the same draw style the attributes use (16-bit
big-endian words of one BLAKE2b expansion, `floor(word * total / 65536)`):

```text
entropy = BLAKE2b-512("crypto-fighter/artifact-visual-traits/v1" || visualSeed[32])
```

Proposed draws, in order (values are a starting point, not ratified):

| draw | candidates |
|---|---|
| palette | the palette catalogue ids (violet, indigo, gold-heavy, rune-cyan, …) |
| primary material | steel, bone, leather, crystal, wood, cloth |
| accent material | a material different from the primary |
| rune motif | the rune catalogue ids |
| ornament tier | 0 (plain), I, II, III — ornamental density only, never a stat |
| 2D variant | variant index within the family (drawn from the family's variant list) |
| 3D variant | variant index within the family's low-poly variant list |

Every catalogue entry is addressed by a **stable string id**. Renaming an id is
a breaking change: a manifest referencing an unknown id must fail closed and
fall back to a default component, never silently draw something else.

### `visualManifest`

A JSON document, stored off-chain next to the artwork, that makes the
identity reconstructible and verifiable without re-running the generator:

```json
{
  "version": 1,
  "generatorVersion": "artifact-visual/1",
  "artifactId": "<seed hex>",
  "visualSeed": "<hex>",
  "family": "axe",
  "traits": { "palette": "violet-gold", "material": "steel", "runes": "rune-v", "ornament": 2 },
  "layers": [
    { "id": "axe/handle-01", "order": 10, "hash": "<sha256 hex>" },
    { "id": "axe/blade-01", "order": 20, "hash": "<sha256 hex>" }
  ],
  "renders": {
    "illustration": { "uri": "ipfs://<cid>", "mime": "image/webp", "hash": "<sha256 hex>" },
    "model": { "uri": "ipfs://<cid>", "mime": "model/gltf-binary", "hash": "<sha256 hex>" }
  }
}
```

`manifestHash = sha256(canonical JSON of the manifest)` (stable key order, no
whitespace). The manifest is the unit of identity: same `visualSeed` +
`generatorVersion` + catalog version must reproduce the same manifest, and
therefore the same hashes.

### Catalog

Versioned, off-chain, and owned by the project:

```
art-catalog/
  v1/
    index.json          # catalog version, list of components, licenses
    palettes/<id>.json  # name, hex colours, accents
    runes/<id>.json     # motif id, geometry for 2D and 3D
    families/<family>/
      illustration/<variant>.svg|png
      model/<variant>.gltf
```

Each component entry carries: `id` (stable, `family/part`), `family` list it is
compatible with, `layer` and `order`, `material`, `paletteSlots` it accepts,
**anchor** ids it uses (`grip`, `pommel`, `head`, `bladeBase`, `bladeTip`,
`runeSlot`, `glowPoint`), `sha256` of the binary, and provenance
(`author`, `license`, `source`, `createdAt`). Only entries whose license permits
commercial use may ship.

Order of composition is explicit (`order` ascending), identical in concept for
2D layers and 3D sub-meshes, so the illustration and the model share the same
animated/ornamented parts.

### 2D illustration

- One image per artifact is not required: the catalogue defines a **base per
  family × variant** plus **overlay layers** (palette recolour, rune decal,
  ornament parts) chosen by `visualTraits`. A renderer composes them to a
  single transparent-background image at build time and pins the result.
- Output format: WebP (or PNG for crispness), square, transparent, readable
  at 64×64. Text, numbers, frames, UI and watermarks are forbidden.
- The composed image's `sha256` is the `imageHash` published on-chain, so the
  illustration is verifiable against the token even though it lives off-chain.

### 3D low-poly model

- One glTF per family × variant, low-poly, using the project's existing
  material palette and primitive style (`web/src/visuals/fighter.js`).
- The model attaches to the existing rig at the `weapon` group
  (`arms[1] → weapon`, `weapon.position = (0.02, -0.31, 0.19)`), with the
  pivot at the grip anchor and the blade/head direction matching the current
  `blade` mesh orientation. Attachment must not move the fighter root, the
  arm, or the weapon group.
- Because the model reuses the same anchor and axis as the current placeholder,
  hitboxes and attack timing are unaffected: the combat simulation is
  authoritative and does not read the mesh.
- Shared identity with the 2D illustration is by construction: same family,
  same palette id, same material id, same rune motif id, same ornament tier
  layers. No separate random draw is allowed between the two renders.

### Storage and the on-chain footprint

The 64-byte-per-text metadata limit and the transaction size limit make
on-chain image embedding unsuitable for real illustrations. Target:

| what | where |
|---|---|
| illustration, 3D model, manifest | the project's own server: `https://lucianomocchegiani.tech/artifact/<family>-<variant>.webp`, served by the `web` nginx from `off-chain/art/norm` — decision **D2 resolved** (IPFS/Arweave deferred) |
| `image`, `mediaType`, `imageHash` | CIP-25 label 721 of the `finalize` tx (existing fields) |
| `visualManifestHash`, `generatorVersion`, `visualSeed` | same CIP-25 entry (new fields) or, if it grows, a CIP-68 datum (decision **D3**) |

On-chain data is a **reference and a hash**; nothing relies on Plutus reading
it. A verifier downloads the manifest and the render, checks `sha256` against
the on-chain `imageHash`/`visualManifestHash`, and recomputes `visualSeed` from
the token's asset name (the seed) to confirm the manifest belongs to that
token.

`image` in metadata is a plain URI string (`ipfs://…`, `ar://…` or `https://…`)
and fits the 64-byte limit without chunking. The current chunked `data:` form
is the state to migrate away from; artifacts already minted keep it forever
(the metadata is immutable), so both forms must remain readable.

## Incremental plan

1. **Spec and catalog skeleton** (this document + `art-catalog/v1/index.json`
   with palette, material, rune and family ids; no binaries).
2. **`visualSeed` + `visualTraits` + `visualManifest` builders** in
   `off-chain/src/artifact-visuals.ts`, with test vectors and a golden file, in
   the same style as `artifact-attributes.test.ts`. No rendering yet.
3. **Illustration catalog**: commission or generate the family × variant
   bases; store hashes and licenses; pin them; verify every file's sha256.
4. **Metadata migration**: `artifactNftMetadata` emits `image` as a URI plus
   `imageHash`, `visualManifestHash`, `generatorVersion`; the chunked `data:`
   path stays for the old artifacts only.
5. **Inventory surface**: render the 2D illustration in the hub inventory for
   an artifact the player owns (after the ownership check from
   `character-appearance.md`).
6. **3D models**: glTF per family × variant attached to the `weapon` group;
   verify no change to combat state, hitboxes or animation timing.
7. **Verification tooling**: recompute manifest and hashes from a seed and
   compare with the metadata; report mismatches.

Steps 1–4 need no on-chain change. Step 5 depends on an ownership source that
does not exist yet. None of the steps touch validators.

## Open decisions

- **D1 — weapon families**: eight forms exist (including staff and wand);
  a six-family catalog was requested. Add families or drop forms?
- **D2 — store**: **resolved**: the project's own server
  (`https://lucianomocchegiani.tech/artifact/`), served by the `web` nginx from
  `off-chain/art/norm`. IPFS/Arweave stay deferred until a marketplace needs
  them; the `image` URI scheme is therefore `https://` today. Permanence is
  tied to the domain: if it goes away, the file must be re-pinned elsewhere and
  the metadata cannot be changed (CIP-25 is immutable).
- **D3 — where the extra visual fields live**: CIP-25 entry (limited to 64
  bytes per text field, immutable) or a CIP-68 reference NFT with a mutable
  datum. CIP-68 is the only path that lets the visual be updated without a new
  mint, but it changes the minting shape (`artifact_request_policy` mints a
  single token today) and would require a validator change — out of scope for
  this change.
- **D4 — who produces the art**: commissioned illustration, generated
  (AI-assisted) bases, or drawn SVG paths by hand. The pipeline only requires
  a stable `family/variant` device with hashes and licenses.
- **D5 — artwork that changes**: since CIP-25 is immutable, an artifact that
  should gain ornament with progression needs D3 first.
- **D6 — palette constraints**: whether the palette catalogue is free
  (`visualTraits` picks) or fixed to the project's palette only.

## Verification

Once step 2 exists, the checks are pure functions and belong in unit tests:

- `visualSeed` is 32 bytes and depends only on the seed and its domain string.
- `visualTraits` is unchanged for a fixed seed, changes for a modified domain
  version, and reads nothing from `deriveArtifactAttributes`.
- A manifest rebuilt from a seed equals the stored manifest byte-for-byte
  after canonical serialization (`visualManifestHash` matches).
- Each render's `sha256` matches the file it points to and the on-chain
  `imageHash`.
- The 2D and 3D layers of one manifest resolve to the same family, palette,
  material, rune and ornament ids.

## Acceptance criteria

1. The same seed and the same generator/catalog version produce identical
   `visualSeed`, `visualTraits`, manifest and hashes.
2. Statistics come only from `artifact-attributes.ts`; the visual pipeline has
   no access to them and no visual value is ever displayed or parsed as a
   statistic.
3. No visual change alters hitboxes, collisions, functional dimensions,
   statistics, rarity, abilities or animation timing.
4. The 2D illustration and the 3D model of one artifact share family,
   silhouette, material, colour, runes and ornamentation.
5. No image is embedded on-chain anymore for new mints; the token carries
   references and hashes only.
6. `spec/artifact-randomness.md` and this document agree on the metadata
   fields in `artifactNftMetadata`.
7. No Aiken validator, randomness rule or combat rule is modified by this
   work.

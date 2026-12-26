# Artifact visual generation

**Status:** Design proposal. This document defines the intended visual pipeline; it does not claim that the pipeline, asset catalog, metadata format, or renderers are implemented.

## 1. Purpose and scope

Crypto Fighter artifacts have two coordinated representations:

1. **Official collectible artwork (2D):** a detailed, hand-painted illustration used by the NFT, inventory, collection, and detail views.
2. **In-game equipment (3D):** a simplified, performance-conscious representation attached to the existing fighter rig during combat.

Both representations describe the same artifact and share stable identifiers and visual design decisions. The 2D artwork is the canonical collectible presentation; the 3D model is its gameplay presentation.

This specification covers visual identity, deterministic trait selection, asset composition, storage, metadata, versioning, and verification. It does not define combat attributes, randomness eligibility, oracle behavior, minting rules, NFT ownership, or marketplace behavior. Those remain governed by their respective specifications.

## 2. Source-of-truth boundaries

The following boundaries are mandatory:

- The randomness specification remains authoritative for the artifact seed and its derivation from the request and future Cardano block.
- Gameplay attributes, once formally specified, remain authoritative for gameplay values.
- Visual traits are cosmetic data derived from the artifact seed and, where appropriate, the finalized gameplay attributes.
- 2D artwork and 3D models are renderings of the artifact; neither rendering is an authority for gameplay.
- Changing artwork, a texture, a model, or a renderer must never change the artifact seed, gameplay attributes, combat behavior, hitboxes, hurtboxes, collision, attack timing, or animation timing.
- A visual rarity treatment must not add hidden gameplay bonuses.

The current `weapon-randomness.md` describes a 32-byte seed using the `crypto-fighter/weapon-seed/v2` domain and currently mints a shell NFT. Attribute derivation and final metadata are still open there. This document therefore does not assume that a complete attribute schema or a final NFT metadata schema already exists.

## 3. Art direction

The official collectible style is **Crypto Fighter — Dark Fantasy Collectibles**:

- Stylized dark-fantasy RPG illustration with moderate kawaii influence.
- Original, mature item silhouettes and design language; avoid anime-like facial conventions and avoid copying another game's assets, branding, or distinctive designs.
- Detailed material rendering: steel, aged metal, bone, leather, wood, cloth, crystal, and magical energy.
- Dramatic lighting, controlled glow, readable silhouettes, and deliberate contrast.
- Deep violet, purple, and indigo may be used as a recognizable palette, with restrained warm gold and cyan magical accents. Individual families and artifact identities may introduce other compatible colors.
- The item is the subject. Do not include a character, hand, UI frame, title, lettering, watermark, or unrelated scene elements in the official isolated item artwork.
- The artwork must remain legible at inventory-thumbnail size as well as at full resolution.

The 2D collectible artwork should normally be delivered on a transparent background. Backgrounds used by a marketplace or game UI are presentation layers and are not baked into the canonical item image.

## 4. Artifact identity and visual seed

### 4.1 Canonical artifact seed

The canonical artifact seed is supplied by the randomness/minting flow. In the current draft this is called `weaponSeed`, even though the artifact catalog includes more than weapons. This specification treats it as an opaque, fixed-length seed and does not redefine its derivation.

### 4.2 Separate visual seed

Visual selection must use a domain-separated seed so that visual generation cannot consume, mutate, or redefine gameplay randomness.

Proposed derivation:

```text
visualSeed = BLAKE2b-256(
  UTF8("crypto-fighter/artifact-visual/v1") || artifactSeed
)
```

For compatibility with the current randomness draft, `artifactSeed` is the exact 32-byte seed minted as the shell NFT asset name (currently named `weaponSeed`). Concatenation is byte concatenation, not text/hex concatenation.

The visual domain and version are independent from the gameplay seed domain. A future visual pipeline version may derive a new visual seed under a new domain without changing the NFT's canonical artifact seed or gameplay attributes.

### 4.3 Deterministic trait selection

A deterministic function will select visual traits from `visualSeed` and the finalized artifact data:

```text
deriveVisualTraits(visualSeed, artifactDescriptor, visualCatalogVersion)
  -> VisualTraits
```

The function must be pure: the same inputs and catalog version produce the same canonical trait document.

The exact byte-to-trait mapping, weighting tables, rejection-sampling rules, and trait schema are intentionally **not finalized** by this document. They must be specified, versioned, and covered by shared test vectors before production use. Do not use language-runtime randomness, timestamps, network responses, mutable global state, or unseeded AI generation to select final traits.

## 5. Visual trait model

The visual trait model describes appearance only. Its eventual schema should be versioned and should use stable catalog IDs rather than arbitrary user-provided values.

Candidate trait dimensions include:

- **Family and form:** the artifact category and silhouette family.
- **Base construction:** blade/head/limb/body shape, proportions, and structural details.
- **Material:** steel, iron, obsidian, bone, wood, leather, crystal, cloth, or other allowlisted material.
- **Palette:** primary, secondary, and accent palette IDs.
- **Ornament:** guard, pommel, bindings, engravings, trim, spikes, filigree, and other compatible details.
- **Rune or magical motif:** an allowlisted symbol family and its placement.
- **Energy treatment:** glow, particles, aura, elemental effect, or no effect.
- **Presentation profile:** lighting and framing choices for the official 2D artwork.

Not every dimension applies to every artifact family. The catalog must declare compatibility rather than relying on ad hoc renderer guesses.

Visual trait names and IDs are not gameplay attributes. A trait called `heavy`, for example, must not be interpreted as increased damage, weight, or attack delay unless a separate gameplay specification explicitly defines that behavior.

## 6. Artifact families and catalog compatibility

The current randomness draft lists six weapon forms:

- Axe
- Sword
- Dual daggers
- Spear
- Bow
- Hammer

The visual catalog must support each family with recognizable silhouettes. It must not reduce the first release to sword-only assets.

The randomness draft also identifies armor, jewelry, and wings/cape artifact slots, but leaves some of their concrete forms open. Their visual sub-catalogs should be added only after those forms are defined. Do not invent finalized form IDs in this document.

Each catalog entry should declare, at minimum:

- Stable asset ID and catalog version.
- Compatible artifact families/forms.
- Layer role (base, material treatment, ornament, rune, effect, or other explicit role).
- Canvas bounds and anchor/origin.
- Layer order and blend/compositing behavior.
- Compatibility constraints and exclusions.
- License/provenance and source-file reference.
- Content hash of the source asset.

Invalid combinations must fail validation and use an explicit fallback; they must not silently select a different random asset.

## 7. Relationship between attributes, rarity, and appearance

Visual appearance may communicate finalized artifact data, but it must never redefine it.

The current randomness draft proposes:

- Weapon statistics: attack, speed, and range.
- Armor statistics: defense and speed.
- Jewelry and wings/cape: no direct statistics in the draft.
- A tier-based rarity classification derived from the highest nonzero statistic or ability tier.
- Rarity as visual presentation only, with no additional hidden combat bonus.

If those rules remain in the final attribute specification, the visual system may map them to restrained visual cues. Candidate mappings include:

| Gameplay concept | Possible visual expression |
| --- | --- |
| Attack | More aggressive edges, tips, or striking geometry |
| Speed | Lighter visual construction and more aerodynamic lines |
| Range | Longer proportions where the artifact family supports them |
| Ability tier | More elaborate rune work or a stronger controlled energy effect |
| Common / Rare / Epic | Increasing ornament and material/presentation complexity |

These are presentation suggestions, not a finalized deterministic mapping. The mapping must be explicit and testable before it is used to generate production NFTs.

Visual cues must not misrepresent values. For example, a longer-looking weapon must not change its combat hitbox. A glow must not imply an ability that the metadata does not declare. If an artifact has no ability, the visual system must not add an effect that falsely communicates one.

**Open specification issue:** `weapon-randomness.md` currently says every artifact has one ability at tier I, II, or III, while earlier design discussions included a possible grade 0/no-ability state. This document does not resolve that conflict. The attribute specification must settle it before ability visuals are finalized.

## 8. 2D collectible artwork pipeline

The 2D artwork is generated once for a finalized artifact descriptor and pinned visual catalog version. It is then stored and referenced; clients must not regenerate it on every view.

Proposed pipeline:

1. Load the canonical artifact seed and finalized artifact descriptor.
2. Resolve the visual pipeline version and immutable catalog version.
3. Derive `visualSeed` and deterministic `VisualTraits`.
4. Resolve compatible source layers by stable IDs.
5. Validate family compatibility, anchors, dimensions, and required layers.
6. Composite the layers in a canonical order.
7. Apply a pinned rendering and export configuration.
8. Produce the final image and canonical visual manifest.
9. Calculate and persist image and manifest hashes.
10. Store the image and manifest at immutable, content-addressed locations.
11. Attach the resulting references to the NFT metadata according to the metadata specification.

Recommended initial deliverable: a square transparent PNG with a consistent canvas and safe margins. Exact pixel dimensions, color profile, bit depth, and export settings must be fixed in the implementation specification before assets are generated at scale.

AI-assisted image creation may be used as an **asset-authoring tool** for source artwork. It must not be treated as a deterministic runtime renderer. Generated source assets must be reviewed, assigned stable IDs, checked for compatibility and provenance, and pinned by content hash before entering the production catalog.

## 9. 3D combat representation

The 3D representation is a simplified in-game counterpart of the same artifact, not a separate randomly generated item.

- Reuse the same stable `artifactId` and visual identity.
- Prefer the existing low-poly fighter style and rendering pipeline.
- Preserve a recognizable silhouette, primary material, palette, and signature ornament/rune from the 2D artwork.
- Use optimized geometry, textures, and effects appropriate to the game's performance budget.
- Attach the model through a catalog-defined attachment point and orientation.
- Define compatibility with the existing fighter rig and both body presets where applicable.
- Use a stable model ID and animation profile; do not infer animation behavior from arbitrary client data.

The 3D model is cosmetic. It must not modify the combat root, physics body, collision shape, hitboxes, hurtboxes, movement, attack reach, timing, or server-side combat calculations. Where a gameplay weapon has a defined range or hitbox, that behavior remains controlled by the combat rules and server-authoritative data, not by model dimensions.

If a 3D counterpart is unavailable, the game should use a known family-level fallback model or omit the cosmetic model. It must not substitute a model that implies different gameplay properties.

## 10. Visual manifest

Every finalized artwork should have a canonical manifest that makes its visual recipe auditable and reproducible.

The manifest should include:

- Manifest schema version.
- Artifact ID and canonical artifact seed reference (or a safe public representation of it).
- Visual seed derivation domain/version.
- Visual pipeline version.
- Visual catalog version and catalog content hash.
- Finalized artifact descriptor version/hash used as input.
- Complete selected `VisualTraits`.
- Ordered source layer IDs and their content hashes.
- Composition parameters, anchors, and transforms.
- Renderer/exporter identity and pinned version.
- Output dimensions and encoding configuration.
- Final image content hash.
- Optional 3D model ID, model content hash, attachment profile, and animation profile.

The manifest must be serialized canonically before hashing: stable key ordering, stable number representation, UTF-8 encoding, and no environment-dependent fields. Volatile data such as generation timestamps may be stored as operational metadata outside the canonical hashed document.

A manifest hash proves integrity of that manifest when checked against the stored bytes. It does not, by itself, prove that the source assets are original, that the selection algorithm was fair, or that the artwork follows the declared rules. Those claims require access to the versioned catalog, algorithm, and verification procedure.

## 11. Storage and NFT metadata

Store full artwork and manifests off-chain using immutable, content-addressed storage (for example, IPFS or Arweave, subject to the project's availability and pinning strategy). A URI alone is not an integrity guarantee; consumers must verify the corresponding content hash.

The NFT metadata should reference, rather than embed, large artwork and manifest payloads. The final metadata schema and CIP standard must be selected in the metadata specification. Candidate fields include:

- Artifact identity and finalized gameplay attributes.
- Official 2D image URI and image hash.
- Visual manifest URI and manifest hash.
- Visual pipeline/catalog version.
- Optional 3D model reference for supported game clients.

Do not place large PNG base64 payloads or full manifests directly into transaction metadata. Keep within Cardano transaction and metadata constraints.

CIP-25 auxiliary metadata is not readable by Plutus validators. Therefore, a validator cannot enforce a value merely because it appears in CIP-25 metadata. If a future protocol requirement needs an on-chain-verifiable commitment, define it explicitly in the relevant datum, minting policy, reference-token datum, or other on-chain structure. Do not imply that an off-chain image URI or metadata hash is automatically enforced by the current validator.

The visual pipeline must not require changes to the loan, request, oracle, finalize, or cancel lifecycle unless a separate protocol design demonstrates that such a change is necessary.

## 12. Reproducibility and verification

The project should provide an offline verifier that accepts an artifact descriptor, visual seed, pinned catalog, and manifest, then checks:

1. The visual seed matches the documented derivation.
2. Every selected trait is valid for the artifact family and catalog version.
3. Every referenced source asset exists and matches its declared hash.
4. Layer order and composition parameters are valid.
5. The manifest canonical hash matches.
6. Re-rendering with the pinned renderer/exporter produces the expected image hash.

Exact byte-for-byte output requires pinned rendering dependencies and export settings. PNG output may vary if renderer, encoder, compression, color management, or metadata behavior changes. The implementation must pin these dependencies or define a canonical intermediate representation and byte-normalization procedure.

A renderer upgrade must not silently overwrite historical artwork. Existing NFTs continue to reference their original image and manifest. A new rendering may be published only as an explicitly versioned presentation update; it must not alter the canonical artifact seed or gameplay attributes.

Shared test vectors should cover seed derivation, trait selection, invalid combinations, canonical manifest serialization, and image hash verification. At least one test vector per artifact family is required once the corresponding catalog exists.

## 13. Trust and security boundaries

- The server must accept only known artifact descriptors, visual catalog versions, and stable asset IDs.
- Clients must not submit arbitrary model files, geometry, texture URLs, SVG, shaders, or untrusted rendering instructions as authoritative artifact data.
- The renderer must treat manifest and metadata content as untrusted input and validate sizes, formats, references, and compatibility.
- External image/model URLs must be restricted to approved content-addressed sources or a controlled asset gateway.
- Visual metadata must never be used as proof of NFT ownership. Ownership checks remain a separate wallet/indexer/server responsibility as described by the wallet and appearance specifications.
- A visual hash verifies content integrity, not NFT ownership, rarity fairness, randomness fairness, or gameplay correctness.

## 14. Accessibility and presentation

- Preserve a clear silhouette and readable contrast at small inventory sizes.
- Do not communicate rarity, ability, or gameplay-relevant information through color alone.
- Provide textual names and metadata labels alongside visual cues.
- Keep visual effects restrained enough that they do not obscure the artifact's shape.
- In combat, maintain clear player and opponent readability and do not allow cosmetic effects to hide attacks or combat state.

## 15. Rollout plan

The recommended implementation sequence is:

1. Finalize the artifact attribute schema and resolve the ability-tier/grade-0 ambiguity in `weapon-randomness.md`.
2. Define the versioned `VisualTraits` schema and deterministic trait-selection algorithm with test vectors.
3. Define the catalog schema and establish the six weapon-family silhouette sets.
4. Produce and review the first pinned 2D source asset catalog.
5. Implement deterministic 2D composition, manifest generation, hashing, and offline verification.
6. Define stable 3D counterpart IDs and map the catalog to the existing fighter rig.
7. Select the final NFT metadata format and storage/pinning strategy.
8. Integrate artwork references into mint/finalize only after size, metadata, and lifecycle tests pass.

This order deliberately keeps visual generation downstream of the canonical artifact seed and finalized attributes.

## 16. Non-goals

This specification does not:

- Change the future-block randomness algorithm or oracle trust model.
- Define probability tables, gameplay stats, abilities, or combat balance.
- Change artifact eligibility, ticket burning, ADA reserve, request deadlines, or mint/cancel rules.
- Implement NFT ownership verification, trading, marketplace behavior, or progression.
- Allow player-uploaded models, arbitrary textures, freeform geometry, or user-controlled URLs.
- Make visual rarity a source of gameplay power.
- Require on-chain rendering or on-chain storage of full artwork.
- Claim that any renderer, catalog, asset set, metadata schema, or verifier is already implemented.

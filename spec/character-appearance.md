# Character appearance and equipment

## Status

The lobby wardrobe stores an allowlisted free test catalog in this browser and presents four equipment slots: full armor, cape/wings, weapon artifact, and jewelry. Full armor maps to the existing head/torso/legs visual fields; the other slots use allowlisted appearance IDs. Casual rooms accept one server-validated appearance update at match start; on-chain rooms accept updates during preparation. Both clients render the room's accepted IDs. This does not verify NFT ownership. The fighter still uses low-poly primitives.

## Goal

Let a player choose a masculine- or feminine-presenting fighter body and customize its appearance, while keeping the existing fighter identity, combat readability, and gameplay behavior intact. Treat the wallet as a future way to unlock eligible cosmetics, not as a requirement to play or customize the free catalog.

## Reference and visual direction

Use DDTank as a reference for the *idea* of selecting a male/female character and dressing that avatar with outfits and accessories: [character creation guide](https://ddt.ngames.com/guides?id=418), [outfits and accessories guide](https://ddt.ngames.com/guides?id=503). Do not copy its characters, art, UI, assets, names, or branding.

Crypto Fighter should retain its own low-poly, readable 3D style with a kawaii dark-fantasy edge: deep violet and rose-pink armor, cute expressive features, and a few rough details. Keep both players distinguishable at the current side-view combat camera and preserve clear attack/defense effects.

## Player experience

- The player gets a character preview and an equipment view before matchmaking; the same view is reused in the authorized match-preparation phase.
- The player explicitly chooses one of two visual body presets, labelled **Masculino** and **Femenino**. This is an avatar appearance choice only; it does not represent player identity or affect matchmaking.
- The target equipment view has exactly four slots: **Armadura completa**, **Capa o alas**, **Artefacto (arma)**, and **Joyería**. There are no separate head, torso, or leg slots in the target UI.
- Items are equipped/removed from an inventory grid by drag-and-drop, with keyboard and touch alternatives. Replacing an occupied slot returns the previous item to the inventory.
- The free catalog is usable without connecting a wallet. Save the selection locally for the first iteration; do not imply account-level or cross-device persistence.
- The player can return to a default outfit at any time.

## Appearance model

A loadout is a versioned, allowlisted selection of stable IDs: one body preset and zero or one item ID for each visible equipment slot. The current wire format retains legacy head/torso/legs fields for full armor and adds allowlisted accessory, weapon, and jewelry IDs. It must not accept client-provided geometry, arbitrary colors, image URLs, or model files. Item IDs resolve through the shared catalog to approved local visual definitions. Legacy local data must not be silently discarded; new fields default safely when restoring older saved loadouts.

The body preset and visual clothing do not change gameplay dimensions, movement parameters, attack timing, hitboxes, hurtboxes, collision behavior, or animation timing. Clothes and accessories must not obscure the weapon, shield, damage state, player color, or important attack telegraphs. A weapon artifact must not grant gameplay effects unless those effects are separately defined and enforced by the combat rules/server.

The renderer should compose clothing from modular visual parts attached to the existing fighter model/rig where practical. Items must fit both body presets or declare the specific supported preset(s); unsupported combinations are rejected and fall back to a valid default. Cosmetic meshes must not alter the combat root or physics representation.

## Match presentation and trust boundary

Both clients in a match render the same server-accepted appearance for each player. The server validates IDs against the catalog and clients render those IDs, not an arbitrary model payload. Casual appearance is accepted once when the match starts; on-chain appearance can change during preparation and freezes when that phase ends. Appearance updates never affect combat rules.

Appearance is sent through the existing room connection for guests and wallet users; no wallet address or inventory is shared. This does not change room allocation or on-chain authentication. Opponents receive only equipped appearance IDs.

## Wallet and future ownership checks

Wallet connection is optional for the free catalog. No appearance is described as NFT-owned, verified, or on-chain unless a server-side ownership check for an explicitly configured network and asset policy has succeeded. A browser-only claim is not proof of ownership. If verification is unavailable, errors, or returns an unsupported network, the exclusive item is unavailable and the player can still use a free loadout. Do not add wallet addresses to public match appearance data.

The current project does not specify a cosmetic collection, policy ID, network, indexer/provider, or ownership lifecycle. These must be decided separately before implementing wallet-gated items; this spec does not select them.

## Accessibility and readability

- Equipment controls are keyboard-operable, have visible focus, and expose selected/equipped state to assistive technology; drag-and-drop is not the only interaction.
- Do not communicate selection or player identity by color alone; retain distinct player-side cues in the interface.
- Preview and outfit changes must respect reduced-motion preferences.
- Keep the fighter silhouette and attack/defense cues readable at the existing arena scale and on small screens.

## Out of scope

- Character stats, body size advantages, gameplay-affecting equipment, skins that hide combat cues, free-form color/model editing, user uploads, trading, marketplace transactions, progression, and new wallet/account systems.
- Changing room allocation, on-chain validators or transactions; implementing cosmetic NFTs, asset ownership verification, trading, or account-level inventory.
- Replacing the current art direction or copying DDTank assets/design.

## Acceptance criteria

1. A player can choose either body preset and equip/remove items in the four target equipment slots in the preview, without a wallet.
2. A reload restores the locally saved valid loadout; unknown or incompatible IDs fall back safely to defaults, and legacy stored data is not silently discarded.
3. Both body presets use identical gameplay dimensions and combat behavior; wardrobe changes do not affect combat state or hitboxes.
4. Match rendering consumes only catalog IDs and renders the same server-accepted appearance for both clients; casual loadout is accepted once and on-chain loadout freezes after preparation.
5. Equipment remains accessible by keyboard and screen readers, provides a non-drag alternative, respects reduced motion, and does not reduce combat readability.
6. No UI or documentation claims NFT ownership or on-chain verification before that capability exists.

## References

- DDTank, [Create Character](https://ddt.ngames.com/guides?id=418): male/female character selection.
- DDTank, [guide](https://ddt.ngames.com/guides?id=503): outfits and accessories.

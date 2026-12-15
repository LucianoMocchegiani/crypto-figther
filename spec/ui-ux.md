# User interface and experience

## Status and scope

This document defines the game hub and its views. The **Loans** view is a local demonstration connected to the lab model; it does not change combat, matchmaking, room messages, contracts, wallet behavior, or on-chain operations.

The application already has a lobby, local wardrobe, combat, and result screens. The implemented wardrobe still uses the legacy head, torso, legs, and accessory slots. This document proposes replacing those in the UI with the four slots below. Migration of the loadout synchronized during preparation must be coordinated with the room/on-chain work before changing that contract.

No promotional landing page is added: **Play** is the entry to the game lobby. A marketing landing page can come after the protocol is complete.

## Main navigation

On desktop, the hub has persistent navigation with these views, in order:

1. **Play** — main view; contains the current lobby and mode choice, wallet when required, and matchmaking.
2. **Equipment** — character, slots, and inventory in one view.
3. **Market** — informational view marked **Coming soon**.
4. **Loans** — Preprod P2P lender offers (publish/cancel) plus a local simulator with fictional assets; borrower acceptance remains disabled.
5. **Create artefact** — informational view marked **Coming soon**.
6. **Activity** — local match history and, when verifiable data exists, related on-chain activity.
7. **Help** — controls, essential rules, prototype status, and FAQs.

Wallet/network connection state remains visible in the header as contextual state/action, not as a main view. On narrow screens, navigation adapts to a compact menu, retains access to **Play**, and exposes the active view with text/semantics, not color alone.

Changing sections must not close an active search, leave a room, cancel a transaction, or lose a local selection. If leaving a view could interrupt an operation, preserve state and show a contextual notice; never cancel silently.

## Play

- This is the initial view and retains the current lobby: modes actually available, connection state, search/queue, cancel, and errors.
- The primary CTA is **Find match** when the selected mode's conditions are met.
- Wallet remains optional for casual play. Describe on-chain access only as the client/server currently implement it; do not promise unavailable funds, verification, or settlement.
- During room preparation, reuse Equipment instead of creating a second wardrobe. Selection is locked/enabled according to the room's current authoritative state.

## Test on-chain room phases

Show one stage at a time, with a persistent **Funds → Preparation → Combat → Result** indicator. The server determines the phase; the client clock only displays the received deadline and never authorizes phase progression.

- **Funds:** show each player's state observed on Preprod and the shared deadline. Before opening the wallet, disclose 3 ADA per player (1 ADA in play + 2 ADA guarantee), an additional 0.3 ADA reserve for the initializer, and separate network fees. A signature or submission is not a confirmed deposit. If the deadline expires, explain that combat will not start and offer a refund only after the player's own deposit is observed.
- **Preparation:** reuse Equipment, show both appearances and remaining time, and reflect the room's reported lock state.
- **Countdown:** clean transition view; loadout locked and no wallet actions.
- **Combat:** arena, HUD, and controls without deposit/equipment panels overlaid.
- **Result:** show the server-calculated result and settlement state. Do not offer player declarations/claims. If the server does not settle before timeout, allow any wallet to request the full refund; a submitted transaction is not shown as confirmed until observed on-chain.

Funding-timeout cancellations are terminal Funds states, not combat. The server submits settlement; the only manual post-match funds action is the permissionless refund after timeout. Show pending until Preprod confirmation is observed and explain that the operator decides the result because there is no tribunal.

## Equipment: character and inventory

### Composition

The view is a wardrobe inspired by fighting-game interactions, not a clothing-selection screen:

- Fighter preview in the center.
- Exactly four surrounding slots: **Full armor**, **Cape or wings**, **Artefact (weapon)**, and **Jewelry**.
- Inventory grid in the same view. Dragging an item highlights only compatible slots.
- Equipping an item in an occupied slot replaces it and returns the previous one to inventory. Dragging an equipped item back to inventory unequips it.
- An incompatible, unavailable, or unverified item cannot be equipped; explain why and preserve the previous loadout.
- Explicitly label free/local items and assets whose ownership has been verified. Seeing an NFT in a client query is not enough to call it verified ownership.

### Slots and restrictions

- **Full armor:** one piece covering the body; this UI has no separate head/torso/legs slots.
- **Cape or wings:** one item at a time; cape and wings are alternatives for the same slot.
- **Artefact (weapon):** one item at a time. Do not show combat stats/advantages unsupported by rules and server.
- **Jewelry:** one item at a time, compatible with a ring, necklace, or other catalogued piece. No stacking multiple jewelry items.
- Visual **Masculino** and **Femenino** body presets are presentation choices, not player identity or combat differences.
- Visual equipment never changes size, hitboxes, speed, controls, damage, or attack readability. A weapon with combat effects is enabled only after those rules are defined and implemented, not merely because it appears in inventory.
- Attacks show a sword arc and pose distinguishing light/heavy, direction, and ground/air using authoritative state. Heavy charge strengthens the visual cue without changing rules. With reduced motion, the hit remains clear without pulses or oscillations.

### Accessible interaction and states

- Drag-and-drop is the primary mouse interaction. Each item also has a keyboard/touch alternative: focus it and choose **Equip in…** with compatible slots, or tap item then slot on touchscreens.
- Slots expose name, equipped item, and compatibility. Focus is visible; state does not depend on color alone. Rejected drops preserve the item and explain how to correct them.
- Preview, loading, error, empty inventory, equipped item, replacement, and wallet requirement have visible and announced states without unexpected focus movement.
- During a match, edits are allowed only during the authorized preparation phase. When locked, the UI reflects server state; do not optimistically display a change the server rejected.

### Catalog and ownership

The first iteration may show only free items from the allowlisted catalog. Inventory must not invent quantities, prices, collections, or NFTs. An exclusive cosmetic requires server-side verification of an allowed asset on an agreed network; connecting a wallet is not proof of ownership. Without a verification service/protocol, exclusive items remain unavailable.

## Market — Coming soon

The menu entry opens its own view, not a blank page or simulated market. For now, show a **Coming soon** card, briefly explain that the catalog is being defined, and link back to Equipment/Play. Do not show prices, listings, balances, active purchase buttons, or messages implying transactions are available.

## Loans — Preprod offers and local simulation

The view reads funded offers from the configured Preprod lending address and only displays unexpired UTxOs containing at least the principal in the configured stable unit. Show abbreviated lender, principal, total repayment, due date, and transaction reference. A lender can publish principal/repayment/expiry terms and cancel their own offer; publishing locks the principal plus 2 ADA reserve, and cancellation returns them less the fee. Reuse the game's CIP-30 dialog. Before signing, require complete public validator/Settings/publisher configuration, derive the lending address and compare it with the deployed address, and confirm wallet UTxOs are visible through the Preprod provider. CIP-30 returns a generic testnet identifier and does not prove the wallet is on Preprod. **Taking an offer remains disabled** until publisher signature and price authentication are resolved.

A separate local simulator connects its form to `simulation/loans.mjs`; balances exist only in memory and are discarded on reload. It allows testing an opening capped at 40% projected LTV (including term interest), partial/full repayment, and liquidation with editable ADA/stablecoin price. Partial liquidation is available from 60% LTV, aims for 50%, and covers at most half the debt per operation; full liquidation is available from 75% or after a 24-hour grace period. Lab incentive is 10% in ADA. Show estimated debt, collateral, and LTV; accessible error states explain excess LTV, an unreached threshold, or stale price.

Entered interest is simple interest for the full term (maximum 100%); demo term is 1–365 days. Price and age are simulated. The simulator uses no wallet, funding, real payment, oracle, Yaci, or NFTs. The Preprod lender view can submit real test-network transactions; clearly show terms and confirmation status, and do not present balances/transactions as verified unless observed on-chain or imply these test offers have real-world value.

## Create artefact — Coming soon

The entry opens a dedicated **Coming soon** view distinguishing artefact design from minting as an NFT. Do not show forms, mint previews, fees, minting, publication, or fictional outcomes until rules are defined. Provide a way back to Equipment/Play.

## Activity

### Intended content

Group and clearly label with filters:

- **Matches:** local date/time, mode, reported result, duration, and stocks/damage summary when provided by final state. A room ID may be shown as a reference, not cryptographic proof.
- **On-chain activity:** show only operations with an actual network response (hash and observed state); distinguish server-submitted settlement from wallet-requested refund and from its actual confirmation.

### Transparency and persistence

- Until persistent history is queryable, the first version may store a compact record of completed matches in this browser. Label it **Local history on this device**, explain it can be deleted and does not sync across devices, and confirm before deletion.
- Locally stored results are informational and editable; label them **Reported by room**, never on-chain verified. Do not store seed phrases, keys, signature proofs, or full wallet addresses in this history.
- On-chain activity appears only if the operation occurred and its identifier/state came from a real source. Without a reliable index/query, show unavailable or an empty list; do not fabricate events or infer them from a button click.
- Read errors do not delete local records. A future persistent source needs a separate data/privacy decision.

## Help

Collect controls, basic rules, and product limits. Displayed keyboard controls must match implemented input:

| Action | Keys |
|---|---|
| Move | `A` / `D` or `←` / `→` |
| Jump | `W` or `Space` |
| Crouch / fast-fall | `S` or `↓` |
| Defense / evasion | `Shift` |
| Light attack | `J` |
| Heavy attack | Hold `K` to charge and release to execute |

Help briefly explains: accumulated damage is not health; stocks are lives; clock, result, and visible rules correspond to the active mode/protocol. If rules are still under development, label them as a prototype, not final rules.

Also state directly that casual play is off-chain; wallet is optional for casual; wallet connection alone does not prove cosmetic ownership; and test on-chain mode has the network/operational limits described by the product. Do not recommend connecting a wallet with real funds to test flows.

Current combat requires a keyboard; hub navigation must work with keyboard, mouse, and touch. Do not claim touch combat support until designed and implemented. Help must be readable, keyboard-operable, screen-reader compatible, and respect `prefers-reduced-motion`.

## Visual direction and shared behavior

- Keep the existing dark visual language and cyan/orange player accents, with legible hierarchy and sufficient contrast.
- Keep connection, network, matchmaking, preparation, error, and transaction states visible; distinguish local, server-reported, and network-confirmed data.
- Do not use color alone for state/equipment. Provide visible keyboard focus and accessible names.
- Responsive mobile reflow without horizontal scrolling, comfortable touch targets, and no hidden CTA/important state. Do not shrink text excessively.
- Decorative animation respects reduced-motion preferences; visuals never change combat simulation.

## Out of scope

- Changes to room protocol, assignment, authentication, on-chain contracts/transactions, settlement, or combat rules.
- Implementing Market, buying/selling, minting, real NFT inventory, staking, or yield.
- Changing weapon balance or enabling NFT-based combat advantages.
- Marketing landing page, rankings, friends, chat, seasons, or persistent profiles/accounts.

## Acceptance criteria for future implementation

1. Navigation contains Play, Equipment, Market, Loans, Create artefact, Activity, and Help; Market/Create artefact honestly show Coming soon.
2. Equipment shows character, exactly four slots, and inventory grid in a reusable view for preparation.
3. Equip/replace/unequip works via drag; equivalent accessible keyboard/touch path and clear rejection of incompatible items exist.
4. Appearance does not change hitboxes or behavior; no unverified ownership/combat effect is claimed.
5. Help documents implemented keys and accurately describes game limits/status.
6. Activity distinguishes local/reported records from confirmed operations; no transaction/result/sync is fabricated.
7. Navigation preserves active state and passes keyboard, screen-reader, mobile, and reduced-motion review.
8. Loans lets a lender publish and cancel funded Preprod offers through the game's CIP-30 wallet, keeps local simulation separate, and leaves borrower acceptance disabled while price authentication and publisher-signature requirements remain unresolved.

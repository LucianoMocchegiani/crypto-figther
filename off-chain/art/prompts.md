# Artifact base illustration prompts (v1)

Three files per `family` (variants 1..3). All 15 forms of `ARTIFACT_FORMS` → 45 in total.
Output: square 1:1,
transparent background, ~1024-1254 px. Name them `off-chain/art/base/<family>-<variant>.png`.

Normalized copies (512x512 WebP) live in `off-chain/art/norm/<family>-<variant>.webp`:

```
magick "<family>-<variant>.png" -trim +repage -background none -gravity center ^
  -extent "%[fx:max(w,h)*1.12]x%[fx:max(w,h)*1.12]" ^
  -resize 512x512 -quality 90 "..\norm\<family>-<variant>.webp"
```

Generator version: `artifact-visual/1`. Families are the 15 forms of `ARTIFACT_FORMS`
(decision D1): axe, sword, dual-daggers, spear, bow, hammer, staff, wand (weapon);
light-armor, heavy-armor, cloth-armor (armor); ring, necklace, earring (jewelry);
wings, cape (wings).

## Base prompt (paste before every variant line)

```
Dark fantasy RPG collectible item icon, hand-painted 2D digital illustration, slightly kawaii
proportions but mature forms (not anime), single object centered, transparent background,
square 1:1, steel bone leather crystal and glowing rune materials, palette violet purple indigo
with warm gold accents and cyan rune glow, dramatic rim lighting, subtle magic particles,
clean composition, no character, no hands, no text, no numbers, no frame, no UI, no watermark,
no background scene, crisp silhouette readable at 64x64
```

## Negative prompt

```
text, letters, numbers, watermark, signature, frame, border, ui, hud, background scene,
character, face, hands, multiple objects, photorealistic, 3d render, blurry, low detail
```

## Variants

| family | line to append |
|---|---|
| axe | `a single battle axe, wide crescent blade with cyan runes, wrapped leather haft, gold pommel` |
| sword | `a single longsword, runed blade, gold crossguard with a violet gem` |
| dual-daggers | `a pair of small daggers, crossed, slim steel blades, leather grips` |
| spear | `a single long spear, leaf-shaped steel head with a cyan rune, wooden shaft` |
| bow | `a single recurve bow, dark wood limbs, gold tips, taut string, rune charm` |
| hammer | `a single war hammer, squared steel head with rune bands, thick haft` |
| staff | `a single mage staff, curved wood, floating crystal orb held in gold claws` |
| wand | `a single short wand, slender wood, small violet gem at the tip` |
| light-armor | `a single light leather chest piece, fitted, gold buckles, small cyan rune on the chest` |
| heavy-armor | `a single heavy plate cuirass, broad pauldrons, steel with gold rune engraving` |
| cloth-armor | `a single cloth robe chest piece, deep purple fabric, gold threads, embroidered rune` |
| ring | `a single signet ring, thick gold band, glowing violet gem, tiny rune engraving` |
| necklace | `a single pendant necklace, gold chain, round violet gem in an ornate setting` |
| earring | `a single dangling earring, gold hook, teardrop violet gem, small rune charm` |
| wings | `a pair of spread feathered wings, purple and indigo feathers, cyan glow at the tips` |
| cape | `a single flowing cape, deep purple, gold clasp at the collar, rune embroidery` |

## Consistency notes

- Same model, same seed strategy, same guidance for all 8 (`guidance 4-5` on SDXL/Flux-dev;
  Flux-schnell and gpt-image ignore it).
- Prefer 3-4 candidates per family and pick the one that matches the silhouette best.
- Do NOT bake stats into the image: bars, pips and ornament tiers are overlays drawn later.
- Fill only the base; palette/material/runes come from `visualTraits` in a later pass.
- Variants 1..3 exist per family and match `visualTraits.variant2d` (0..2 → variant 1..3).

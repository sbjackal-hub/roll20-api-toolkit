# Roll20 API Toolkit

A collection of Roll20 Mod (API) scripts for running a D&D 5e game with a
**mixed party** — some characters on the Classic (2014/legacy 5e OGL) sheet,
others on Beacon (the 2024 "D&D Fifth Edition (5E & 5.5E)" sheet). Covers
NPC import, HP/damage tracking, XP awards, loot rolling and party currency,
token vision/light setup, and an in-game equipment price reference.

Everything here was built and tested against one real campaign, with each
script's degree of Classic/Beacon confidence stated up front — some things
are live-confirmed on real characters, a few are still guesses waiting on a
Beacon NPC to test against. See **Sheet Compatibility** below and each
script's own header comment before relying on it.

## Requirements

- A Roll20 game with the Mod (API) add-on (Pro subscription).
- **Game Settings → Mod (API) Scripts → Sandbox Version = Experimental.**
  Required for anything touching a Beacon sheet (`getSheetItem`/
  `setSheetItem`); harmless to leave on even for Classic-only scripts.
- No external dependencies — every script is a single self-contained `.js`
  file, copy/paste installable.

## Installing a script

Roll20's API sandbox runs every installed script in one shared JavaScript
scope, so two scripts declaring the same top-level `function` or `var` name
will collide. The scripts in this repo that need protecting from that are
already wrapped in an IIFE (`(function () { "use strict"; ... })();`) — you
can install any combination of them together safely. To install one:

1. Open your game → **Settings → Mod (API) Scripts**.
2. Click **New Script**, give it any name (the filename doesn't matter to
   Roll20), and paste in the full contents of the `.js` file.
3. Save. Check the API console output for errors after saving.

Repeat per script. There's no build step and no combining files required —
install exactly the ones you want to use.

## Sheet compatibility

The Classic sheet is fully supported everywhere in this toolkit. Beacon
(D&D 2024) support is extended only where it's been individually confirmed
by live testing or direct field probing — PC experience/level/class, and PC
currency (`cp`/`sp`/`ep`/`gp`/`pp`). Everything involving Beacon **NPCs**
(damage/HP, XP awarding, loot CR lookups, stat-block import) stays
Classic-only for now: there were no Beacon NPCs in the test campaign to
confirm real field names against, and Beacon stores NPC data in a nested
"integrant" entity system rather than flat fields, so nothing here guesses
at that. `scripts/probers/` is how those field names were found for the
things that *are* confirmed, and how to extend this if a Beacon NPC needs
supporting later.

Vision/light (`vision-light-scanner.js`) and price lookup
(`price-lookup.js`) are exceptions to all of the above — they don't touch
NPC-vs-PC sheet internals at all (one reads token properties + generic
character text/integrants for display only, the other is static reference
data), so both work identically regardless of sheet type.

## Repository layout

```
scripts/                   Production scripts — install these for regular play
  attr-dumper.js              Dumps a Classic character's flat attributes to a handout (diagnostic, safe to leave installed)
  vision-light-scanner.js     !scan-vision / !get-token-light / !set-light
  price-lookup.js             !price-check / !price-search / !price-list / !price-categories
  loot-tracker.js             !loot-individual / !loot-hoard / !fund-* / !roll-loot-table / !sell-item / !import-loot-table
  damage-tracker.js           !damage / !heal / !hp-set (Classic NPCs)
  xp-tracker-v2.js            !award-xp / !award-xp-manual (mixed Classic/Beacon PCs)
  npc-importer-target-fixed.js !import-npc-target (Classic NPC stat-block import)

scripts/probers/           Diagnostic tools used to reverse-engineer Beacon
                            sheet field names. Not needed for regular play —
                            kept for extending Beacon support later, or if
                            Roll20 changes the sheet again.
  npc-field-prober.js, npc-field-prober-v2.js, npc-store-exporter.js,
  beacon-vision-prober.js, pc-xp-field-prober.js

scripts/experimental/      Unverified — needs confirmation against a real
                            Beacon NPC before trusting its output.
  npc-importer-beacon.js

scripts/legacy/             Superseded by a script in scripts/ above. Kept
                            for reference only — don't install alongside
                            its replacement.
  xp-tracker.js               → superseded by xp-tracker-v2.js (adds !award-xp-manual)
  npc-importer-classic.js     → superseded by npc-importer-target-fixed.js
                                 (fixes skill-name and saving-throw mapping bugs,
                                 and avoids the dual-sheet "new characters land on
                                 the game's primary/Beacon sheet" problem by
                                 targeting a pre-made Classic character instead
                                 of creating one from scratch)

docs/
  reference.md                 Full command reference + macro setup guide
                                 (original toolkit: import, damage, XP, loot/currency)
  vision-price-addendum.md     Covers the three features added after
                                 reference.md was written: vision/light,
                                 price lookup, and loot-roll recording
```

## Documentation

Start with **`docs/reference.md`** for the core command set (NPC import,
damage/heal, XP, loot & currency) and full macro setup instructions —
including a Roll20-specific gotcha about macros needing to be pasted as a
single unbroken line, and the exact `?{}` prompt count/order every macro
needs. Then **`docs/vision-price-addendum.md`** for vision/light setup,
the price-lookup command, and loot-roll recording, which were added after
the main reference doc was written.

## Known limitations

- Beacon NPC data (HP, XP, CR, traits) is unsupported — see **Sheet
  compatibility** above.
- Classic NPC skill/saving-throw parsing on import ignores parenthetical
  caveats (e.g. "+7 involving weaker targets") — only the flat numeric
  bonus and proficiency flag are captured.
- Beacon PC currency: `gp`/`ep` are live-confirmed; `cp`/`sp`/`pp` share the
  identical code path but haven't been individually spot-checked on a real
  sheet — worth a quick glance the first time one comes up in play.
- `!set-light` applies identical settings to every token in the current
  selection — select one token (or a group that should all share the exact
  same vision config) at a time.

Full details on all of the above are in `docs/reference.md`'s **Known
Limitations** section and each script's own header comment.

## License

MIT — see `LICENSE`. Use, modify, and share freely.

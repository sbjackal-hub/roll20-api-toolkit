# Addendum — Vision/Light, Price Lookup, and Loot Recording

`docs/reference.md` is the original toolkit reference and predates three
features that were added after it was written. This addendum covers those;
read it alongside `reference.md` rather than as a replacement.

---

## Vision & Light (`scripts/vision-light-scanner.js`)

Works on **both Classic and Beacon** character sheets, and reads/writes
**token** Dynamic Lighting properties directly (not sheet attributes), so it
applies to any token regardless of which sheet its character uses.

**`!scan-vision|<Character Name>`**
Scans a character's sheet for vision-related traits/features (Darkvision,
Blindsight, Truesight, Tremorsense, Devil's Sight) and light-emitting
inventory items (torches, lanterns, sunrods, etc.), and reports feet-ranges
where they could be determined from the text. Beacon: reads the `store`
integrant data (Sense-type and Item-type integrants). Classic: reads
`repeating_traits_*` and `repeating_inventory_*` prose, since Classic sheets
have no structured numeric vision field — only free text — so extraction is
regex-based and worth a manual sanity check against the sheet.

**`!get-token-light|<Token Name>` or `!get-token-light|selected`**
Dumps a token's current Dynamic Lighting settings: sight enabled, night
vision distance, night vision effect (tint), light-sensitivity multiplier,
emitted bright/dim light radii. Works with one selected token or several —
each selected token is reported individually, not merged.

**`!set-light|<Token Name or "selected">|sight=on/off|dark=<feet>/off|bright=<feet>/off|dim=<feet>/off|effect=<name>/off`**
Configures a token's Dynamic Lighting to match a creature's vision. Every
key is optional — omit or leave a key's value blank to leave that property
untouched (important for macro use: an unfilled `?{}` prompt sends an empty
value, and empty means "skip," not "clear"). `off`/`clear`/`none` clears that
specific property instead. `effect=` sets `night_vision_effect` (e.g.
`nocturnal`); the script capitalizes it automatically. **If multiple tokens
are selected, `!set-light` applies the exact same settings to all of them**
identically — there's no per-token variation, so don't multi-select tokens
that need different vision configs in the same command.

### Macros

```
!scan-vision|?{Character Name}
```

```
!get-token-light|?{Token Name (or type selected)|selected}
```

```
!set-light|?{Token Name (or type selected)|selected}|sight=?{Has Sight? on, off, or leave blank to skip}|dark=?{Darkvision feet, 'off' to clear, or leave blank to skip}|bright=?{Emits bright light feet, 'off', or leave blank to skip}|dim=?{Emits dim light feet, 'off', or leave blank to skip}|effect=?{Night vision effect e.g. nocturnal, 'off' to clear, or leave blank to skip}
```

Set **Show as Token Action?** on `SetLight` and `GetTokenLight` (both act on
the selected token(s)); leave `ScanVision` off since it takes a typed
character name, not a selection.

---

## Equipment Price Lookup (`scripts/price-lookup.js`)

A player-facing reference tool built from a NotebookLM-generated price list
covering Southlands and D&D 5e core equipment (229 items). The item data is
embedded directly in the script as `ITEMS` — there's no external file
dependency, so installing the script is a single copy/paste.

**`!price-check|<item name>`**
Looks up an item. Exact match (case-insensitive) returns full details
immediately. No exact match falls back to partial (substring) matching:
a single partial match is shown in full; 2–10 partial matches on a query of
5+ characters are all shown in full detail; anything broader shows a
name-and-cost-only "did you mean" list (capped at 15, with a pointer to
`!price-search` for the rest).

**`!price-search|<keyword>`**
Always does a broad partial-match search and lists every hit as
name + cost only, regardless of match count — the "show me everything with
this in the name" command, as opposed to `!price-check`'s "give me the one
item's details" default.

**`!price-list|<category keyword>`**
Lists every item under a matching category/subcategory.

**`!price-categories`**
Lists all available categories.

All four commands whisper their result — to the GM if the caller is GM,
otherwise to the requesting player — so this is safe to make visible to
players via a shared macro.

### Macros

```
!price-check|?{Item Name}
```

```
!price-search|?{Search Term}
```

```
!price-list|?{Category}
```

```
!price-categories
```

None of these need a token selected, so leave **Show as Token Action?**
unchecked. To let players use these themselves: check **Visible To
Players** when creating each macro (or leave the player-id list blank to
share with everyone), then each player individually needs to check **Show
in Macro Bar** in their own view of the macro for it to land on their
hotbar — there's no way for the GM or the API to force it onto a player's
bar for them; sharing only grants *permission* to use and show it.

---

## Loot Roll Recording (`scripts/loot-tracker.js`)

`!roll-loot-table` now records every roll (not just posts it publicly) to a
GM handout named exactly **`Loot Record`** — create that handout once,
named exactly that (case and spacing matter), before using the command.
Each roll appends a new timestamped (Central time), line-separated entry
listing every item rolled — it does not overwrite previous entries. If no
handout named exactly `Loot Record` exists, the command still posts the
public roll result but whispers a GM-only warning that nothing was
recorded, so a missing/misnamed handout fails loud rather than silently.

This uses the same append pattern as the pre-existing `Scratch Paper`
damage/heal log, including the fix for a Roll20 quirk where an
never-before-edited handout's `notes` field returns the literal string
`"null"` instead of a real empty value — both logs guard against that so a
first roll/log entry never gets a stray `null` prefix.

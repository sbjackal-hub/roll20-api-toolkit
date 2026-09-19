# Roll20 API Toolkit — Reference & Macros

Sheet compatibility: the Classic sheet is fully supported everywhere. For
Beacon (D&D 2024 sheet), there's no published field reference. The rule
this toolkit follows: extend Beacon support only where it's either been
individually confirmed by probing (PC experience/level/class), or where
testing has directly confirmed the same parity (PC currency, following
the same pattern that already worked for PC XP). Everything involving
Beacon *NPCs* stays unsupported for now — there are no Beacon NPCs in
the game to test a field-name guess against, so rather than extend the
parity assumption somewhere it can't be verified, those commands still
skip Beacon NPCs with a warning. If that changes (a Beacon NPC gets
added to the game), the diagnostics below are how to confirm real field
names before turning any of that on.

**NPC stat-block import** (`!import-npc-target`) stays Classic-only
regardless — a full stat block writes dozens of fields including
repeating trait/action rows, and Beacon stores that kind of data in an
"integrant" entity system rather than flat fields, so it wouldn't reduce
to "same name, different API call" even with Beacon NPCs to test against.

---

## Part 1 — Command Reference

### NPC Import

**`!import-npc-target|<Handout Name>`**
Select a token linked to a pre-made, blank Classic NPC character first
(character sheet template must be picked at creation time in the UI — the
API can't set it). Parses a plain-text stat block from the named handout
and populates AC, HP (+ formula), Speed, all six ability scores, Saving
Throws, Skills, Senses, Languages, Challenge (+ XP), Traits, and Actions —
including multi-line traits like spell lists. Wipes previously-imported
Traits/Actions rows first, so re-running on the same token is safe.
Recognizes `Traits`, `Actions`, `Bonus Actions`, `Reactions` as headers.
**Classic only.**

---

### XP Tracking

**`!award-xp`**
Select defeated NPC token(s) *and* PC token(s) together. Sums `npc_xp`
across selected Classic NPCs, splits evenly across selected PCs, adds each
share to current experience. Reports leftover XP from uneven splits
(GM whisper only). Public + GM messages. **NPCs: Classic only** (Beacon
NPCs skipped with a warning). **PCs: both Classic and Beacon**
(auto-detected, individually confirmed) — live-tested on a 5-PC mixed
Classic/Beacon party, correct split to every sheet.

**`!award-xp-manual|<amount>|<optional reason>`**
Select PC token(s) only. Awards the full `<amount>` to *each* selected PC
(not split) — for roleplay/quest/milestone XP. **Classic and Beacon PCs**
— live-tested on a mixed Classic/Beacon selection, full amount landed on
both.

---

### Damage / Healing

**`!damage|<amount>|<optional source>`**
Select Classic NPC token(s). Subtracts from current HP — can go negative
(overkill tracking, no clamp). Blank current HP is treated as full.

**`!heal|<amount>|<optional source>`**
Same as above, adds instead, capped at max HP.

**`!hp-set|<value>`**
Directly overrides current HP. GM-only, no public message.

All three: **Classic only** (Beacon NPCs skipped with a warning — there
are no Beacon NPCs in the game yet to confirm a field-name guess against,
so this stays conservative rather than extending the currency/XP parity
assumption somewhere it can't be verified). All three log a timestamped
line (Central time) to the **Scratch Paper** handout, in addition to
updating the real `hp` attribute.

---

### Loot & Coin Tracking

**`!loot-individual|<shared|split>`**
Select Classic NPC token(s) with `npc_challenge` set (add PC tokens too,
Classic or Beacon, if using `split`). Auto-reads each NPC's CR, rolls
Individual Treasure per DMG tier tables, sums coins, applies via Party
Fund or PC split.

**`!loot-hoard|<tier>|<shared|split>|<optional numRolls>`**
`tier` = `0-4`, `5-10`, `11-16`, or `17+`. Rolls a Treasure Hoard: base
coins (auto-applied), gems/art (reported only — value not auto-added to
currency), and magic item table instructions. If a Rollable Table named
`Magic Item Table <Letter>` exists, rolls on it automatically and lists
real item names; otherwise reports "table not found." `numRolls` defaults
to 1 (DMG recommends 2+ for legendary/lair hoards).

**`!fund-add|<amount>|<shared|split>|<optional note>|<optional denom>`**
Manual coin award (quest pay, trade goods, etc). `denom` is one of
`cp`/`sp`/`ep`/`gp`/`pp`, case-insensitive, and defaults to `gp` when
omitted — every existing macro or typed command still works unchanged.
No unit conversion happens; `<amount>` is taken directly in whatever
denom you name.

**`!fund-withdraw|<amount>|<optional note>|<optional denom>`**
Select recipient PC token(s) — one for a direct single-recipient payout,
or several to split the withdrawal evenly. Debits `<amount>` of `<denom>`
(default `gp`) from the *existing* Party Fund balance and credits it to
the selected PC(s). Different from `split` mode: split only ever
distributes newly-generated coin (from a roll or `!fund-add`); this
pulls from money already saved up. Fails cleanly with the current
balance of that denom shown if Party Fund doesn't have enough.

**`!fund-balance`**
Whispers the Party Fund's current cp/sp/ep/gp/pp totals.

**`!roll-loot-table|<Table Name>|<optional count>`**
Rolls on any Rollable Table by name, weighted by `tableitem` weight.
Item names formatted as `Name | value` have their value parsed and
shown, e.g. "Potion of Healing (worth 50gp)".

**`!sell-item|<value>|<optional item name>|<shared|split>|<optional denom>`**
Converts a value into currency (`denom` defaults to `gp`, same
cp/sp/ep/gp/pp options as above, no unit conversion applied), applied to
fund or split. This is a deliberate separate step from rolling — drawing
an item via `!roll-loot-table` never auto-generates gold; selling is its
own action.

**`!import-loot-table|<Handout Name>|<Table Name>`**
Builds/updates a Rollable Table from a handout. One item per line:
`Item Name | weight | value` (weight and value both optional, default
weight 1). Re-running on an existing table name replaces its contents
rather than duplicating. Handles both real newlines and literal `\n`
text in the source (handles copy/paste artifacts from external tools).

NPC challenge-rating lookups: **Classic only** — same reasoning as
damage tracking, no Beacon NPCs exist yet to confirm a field-name guess
against.

PC currency (shared *and* split): **Classic and Beacon.** Beacon currency
uses the same `cp`/`sp`/`ep`/`gp`/`pp` names as Classic via
`getSheetItem`/`setSheetItem`. **`gp` and `ep` are now live-confirmed** —
verified directly on a Beacon PC's sheet through `!fund-add`, a mixed
Classic/Beacon `!loot-individual|split`, `!fund-withdraw`, and
`!sell-item`, with the running balance staying arithmetically correct
across a chain of sequential transactions. `cp`, `sp`, and `pp` haven't
been individually spot-checked yet, but go through the exact same
`getSheetItem`/`setSheetItem` code path with only the denom name
changing, so there's no real reason to expect them to behave
differently — worth a quick one-off confirmation the first time one
comes up in play, same as `ep` just got. The **Party Fund** itself is
unaffected either way (see below) — it's a plain bookkeeping character
that never has a Beacon sheet UI opened on it, so it always stays on the
flat-attribute path regardless of the game's default sheet.

**Party Fund** is a character named "Party Fund," auto-created on first
use. Deleting it is a safe way to reset — the next currency command
recreates it at zero.

**PC Ledger** is a handout that's overwritten (not appended) with the
current Party Fund balance every time a currency command runs — a live
snapshot, unlike Scratch Paper's growing log. Only reflects `shared`
totals; `split` awards don't touch it.

**Magic Item Table content**: sourced from your own NotebookLM-derived
handouts, imported per lettered slot. Current mapping:
- `southlands-mundane-loot` → Tables A, B
- `southlands-exotic-treasures` → Tables C, D, E
- `southlands-relics-and-magic` → Tables F, G, H, I

Since A/B share content (same for C–E and F–I), any hoard row that rolls
on two letters from the same group (e.g. "A and B") is effectively
rolling the same pool twice — occasional duplicate items in one hoard
result are expected, not a bug.

---

### Diagnostics / Field Discovery

Not needed for regular play — kept for reverse-engineering field names
if Roll20 changes something again.

- **`!dump-npc-attrs|<Character Name>`** — lists all flat attributes on a
  Classic character, written to a handout (chat whispers truncate on
  large lists).
- **`!export-npc-store|<Character Name>`** — pulls the raw Beacon
  `store`/`builder` JSON blob to a handout, for finding field names.
- **`!probe-npc|<Character Name>`** / **`!probe-npc2|<Character Name>`**
  — test guessed `getSheetItem` paths against a Beacon NPC.
- **`!probe-pc-xp|<Character Name>`** — same, for Beacon PC fields (this
  is how `experience`/`level`/`class` were confirmed).

---

### Known Limitations

- New characters created via `createObj` always land on the game's
  *primary* sheet (Beacon, in this game) regardless of the "default
  sheet" settings — those only govern UI-driven actions. This is why
  the NPC importer targets a pre-made Classic character via a selected
  token instead of creating one from scratch.
- Beacon NPC data (abilities, senses, traits, HP, XP, CR) lives in an
  "integrant" entity system, not flat fields — reading simple scalars
  works via `getSheetItem`; writing new traits/senses/etc. is unverified.
  There are also no Beacon NPCs in the game currently to test field-name
  guesses against, so every NPC-facing command (import, damage/heal,
  XP awarding, loot CR lookups) stays Classic-only rather than guessing.
  Use Classic NPCs for anything scripted; if a Beacon NPC ever gets
  added, the diagnostics below are how to confirm real field names
  before extending any of these.
- Beacon PC currency (`cp`/`sp`/`ep`/`gp`/`pp` via `getSheetItem`) started
  as an assumption rather than individual probing, and `gp`/`ep` are now
  confirmed by direct sheet checks across `!fund-add`, `!fund-withdraw`,
  `!sell-item`, and split-mode `!loot-individual`. `cp`/`sp`/`pp` share
  the identical code path (only the denom name differs) but haven't
  individually been spot-checked on a real sheet yet — worth a quick
  glance the first time one comes up. If a denomination ever doesn't
  land, `!probe-pc-xp`-style probing (adapted to try currency paths) is
  how to confirm the real field name.
- Beacon character classification (used by the XP tracker, and by the
  loot tracker for currency split) relies on an unconfirmed `appState`
  probe to tell a Beacon PC from a Beacon NPC — if a Beacon token ever
  gets classified as the wrong type, that's the thing to re-check. This
  has now been exercised successfully across both scripts: a 5-PC mixed
  Classic/Beacon party sorted correctly for `!award-xp`, and the same
  sorting held for `!loot-individual|split`.
- Skill/Saving Throw parsing on import ignores parenthetical caveats
  (e.g. "+7 involving weaker targets") — only the flat numeric bonus and
  proficiency flag are captured.

---

## Part 2 — Macros

Collections tab → Macros → **Add new macro** opens the Edit Macro dialog.
Each field in it maps directly to one thing below — do them in this order
for every macro in the list further down:

- **Name** — type the bold macro name shown above each code block (e.g.
  `Damage`) exactly, with **no `#` and no spaces** — the field's own hint
  is telling you that, since Roll20 turns this into a `#Damage`-style
  token internally and either character breaks it.
- **Actions** — copy the *entire contents of that macro's code block* and
  paste it in as a **single line**, even though it wraps and looks long.
  This box really does mean one command per line, and that includes
  every `?{...}` block belonging to that command — the command name and
  all of its `?{}` prompts have to sit on one unbroken line with no
  Enter key pressed anywhere in between, and no trailing blank line
  after it. Splitting a command from its own `?{}` onto a second line is
  the single most common way this breaks: instead of opening the
  fill-in dialog, Roll20 just sends each line as its own separate,
  unrelated message — which is exactly what a split entry looks like in
  chat (the command runs with nothing filled in, and the leftover
  `?{...}` text gets echoed back literally on the next line instead of
  ever becoming a prompt).
- The **Type @ / Type #** hints underneath are unrelated to anything
  here — those are for pulling in character sheet values or chaining to
  another macro, neither of which these commands use. Ignore them.
- **Test Macro** runs the pasted content immediately from right inside
  the dialog — a fast way to catch a typo'd `|` before you close out,
  though anything needing a selected token will still need one selected
  on the map first, same as running it for real.
- **Show as Token Action?** — check this for any macro that needs a
  token selected before you run it: ImportNPC, Damage, Heal, HPSet,
  AwardXP, AwardXPManual, LootIndividual, LootHoard, and FundAdd/SellItem
  when you're using split mode (the exact same list as "Which need a
  token selected first?" below). Checking it adds the macro to the
  action buttons that appear on a selected token, which is a more
  natural place to reach for it than the general Quickbar when you're
  already looking at that token. Leave it unchecked for FundBalance,
  RollLootTable, and ImportLootTable — nothing wrong with checking it
  anyway, it just won't be reachable without a token selected.
- **Visible To Players (Optional)** — leave this **empty** for every
  macro in this toolkit. Damage tracking, XP awards, currency, and table
  building are all GM-side bookkeeping; an empty field keeps the macro
  private to you. Only fill this in if you deliberately want a specific
  player able to fire the command themselves — `FundBalance` is the one
  plausible candidate, if you'd rather let players check the party's
  own gold than announce it yourself.
- **Save Changes**, then drag the macro from the Macros list onto your
  Quickbar (bottom of the screen) for one-click access without needing
  Show as Token Action at all — the two aren't mutually exclusive, so a
  frequently-used one can live in both places.

`?{Label|...}` prompts from every field in one macro's Actions box pop up
together in a single dialog at click-time — filling in FundAdd's four
fields, for instance, is one click to open it and one click of OK to
send, not four separate prompts (more on the blank-default fields below
the macro list).

### Where each `?{}` goes, and how many a macro needs

`?{}` isn't matched to the script by its Label text at all — Roll20 only
cares about *position*. It resolves every `?{}` in the Actions string
left to right and substitutes the typed (or default) value right where
the `?{}` sat, then sends the whole line as one piece of text. The
script then splits that text on `|` — `args[1]` is whatever sat between
the first and second `|`, `args[2]` the next segment, and so on — with
no awareness a dialog box was ever involved. Two things follow directly
from that:

- **The count has to match exactly**, including every optional field.
  There's no such thing as "skip this `?{}` since I'll usually leave it
  blank" — leaving a `?{}` out of the Actions string removes that
  pipe-delimited slot entirely, so everything typed after it shifts one
  position to the left and lands in the wrong field. An optional field
  still gets its own `?{}`, just with a blank default (`?{Note
  (optional)|}`) so pressing OK empty sends an empty string into that
  slot rather than closing the gap.
- **The order has to match exactly.** Moving a `?{}` earlier or later in
  the Actions string moves that argument to a different position the
  script reads — the Label you gave it in the macro editor is only for
  your own dialog box, the script never sees it.

Here's the exact count and order each macro needs, cross-referenced to
the command signatures in Part 1:

| Macro | # of `?{}` | Fills, in this order |
|---|---|---|
| ImportNPC | 1 | Handout Name |
| AwardXP | 0 | *(none — relies only on the selected tokens; no dialog appears)* |
| AwardXPManual | 2 | Amount, Reason |
| Damage | 2 | Amount, Source |
| Heal | 2 | Amount, Source |
| HPSet | 1 | New HP value |
| LootIndividual | 1 | Mode |
| LootHoard | 3 | Tier, Mode, Number of rolls |
| FundAdd | 4 | Amount, Mode, Note, Denom |
| FundWithdraw | 3 | Amount, Note, Denom — **no Mode**, see below |
| FundBalance | 0 | *(none)* |
| RollLootTable | 2 | Table Name, Count |
| SellItem | 4 | Value, Item Name, Mode, Denom |
| ImportLootTable | 2 | Handout Name, Table Name |

If a macro's Actions string ever needs hand-editing later, count the
`?{...}` blocks themselves — not the raw `|` characters, since a
dropdown like `?{Mode|shared|split}` has pipes of its own that aren't
argument separators — and check that count and order against this
table before saving.

**These are deliberately not in a table.** A markdown table splits its
columns on every unescaped `|` character, and every macro below has
several `|`s inside its own content (that's the whole point of the
pipe-delimited command syntax) — a table cell built that way is exactly
the kind of thing a viewer or copy action can silently mis-split,
producing a stray tab character or a dropped fragment with nothing
visibly wrong on screen. A plain code block has no column-splitting
logic at all: everything inside the fence is copied as the literal
text it displays, one line, nothing invisible.

For each macro: set the Name field to the bold heading, then copy the
entire line inside the code block underneath it into the Actions field.

**ImportNPC**
```
!import-npc-target|?{Handout Name}
```

**AwardXP**
```
!award-xp
```

**AwardXPManual**
```
!award-xp-manual|?{Amount|10}|?{Reason (optional)|}
```

**Damage**
```
!damage|?{Amount|10}|?{Source (optional)|}
```

**Heal**
```
!heal|?{Amount|10}|?{Source (optional)|}
```

**HPSet**
```
!hp-set|?{New HP value}
```

**LootIndividual**
```
!loot-individual|?{Mode|shared|split}
```

**LootHoard**
```
!loot-hoard|?{Tier|0-4|5-10|11-16|17+}|?{Mode|shared|split}|?{Number of rolls|1}
```

**FundAdd**
```
!fund-add|?{Amount|100}|?{Mode|shared|split}|?{Note (optional)|}|?{Denom||gp|cp|sp|ep|pp}
```

**FundWithdraw**
```
!fund-withdraw|?{Amount|10}|?{Note (optional)|}|?{Denom||gp|cp|sp|ep|pp}
```

**FundBalance**
```
!fund-balance
```

**RollLootTable**
```
!roll-loot-table|?{Table Name}|?{Count|1}
```

**SellItem**
```
!sell-item|?{Value|10}|?{Item Name (optional)|}|?{Mode|shared|split}|?{Denom||gp|cp|sp|ep|pp}
```

**ImportLootTable**
```
!import-loot-table|?{Handout Name}|?{Table Name}
```

After pasting one in, before Save Changes: click into the Actions field
and confirm the cursor never wraps to a visible second row marker other
than the natural word-wrap of one long line — an actual line break looks
different from wrapped text in most editors (a wrapped line has no gap
before the next visual row; a real Enter-created line does). Test Macro
is still the fastest confirmation either way — if it echoes the text
back unchanged instead of opening a fill-in dialog, there's a stray
line break or a malformed `?{}` in what got pasted; re-copy straight
from the code block above rather than retyping it by hand.

The `(optional)|` and `Denom|` fields above now open blank rather than
pre-filled, so leaving them alone sends nothing (note) or falls through
to the script's own default of `gp` (denom) — same result as before,
just a more honest "I didn't set one" in the dialog itself.

**`!fund-withdraw` has no Mode field** — unlike FundAdd and SellItem, it
was never shared/split-selectable; it always pays out to whichever PC
token(s) you have selected (split evenly across them if more than one).
The FundWithdraw macro above reflects that with only three prompts —
Amount, Note, Denom — worth remembering if you ever hand-type the
command instead of using the macro, since a stray extra field shifts
everything after it by one position (the Denom you meant to send can
end up silently dropped, with whatever you typed for it landing nowhere
the command reads).

### Confirming a macro worked — don't trust "no error"

A miscounted or reordered `?{}` almost never throws an error, so
neither **Test Macro** nor a clean-looking run in real play is proof the
fields landed where you intended. The scripts only reject a value that
fails a narrow check — mainly "is this a number, and is it positive?"
for Amount/Value fields. A shifted argument usually still passes that
check even though it's sitting in the wrong slot: text like `shared`
lands harmlessly in a Note field, an empty slot just falls back to its
documented default (`gp` for Denom), and nothing about that looks like
a failure. That's exactly what happened with `!fund-withdraw|10|shared||sp`
earlier — no error anywhere in the chain, just gp moving instead of sp,
because `shared` had shifted into Note and the Denom slot was empty by
the time the script read it.

So the one check that actually proves a macro is wired correctly is
reading the GM whisper it sends back after every run, field by field,
against what you meant to type — not just confirming a number changed
somewhere. FundAdd, FundWithdraw, and SellItem all whisper back the
resolved amount *and* denom by name; the loot commands whisper back
which mode (shared/split) it used; Damage/Heal/HPSet whisper back the
before/after HP. If any of those echoed values don't match your intent,
the `?{}` blocks in that macro are miscounted or out of order — the
table above is the fix, not the underlying script. Worth doing once per
macro the first time you set it up, and again anytime you edit one by
hand.

### Which need a token selected first?

| Needs selection | Doesn't need selection |
|---|---|
| ImportNPC | AwardXP¹ |
| Damage | FundBalance |
| Heal | RollLootTable |
| HPSet | ImportLootTable |
| LootIndividual | |
| LootHoard *(only if Mode = split)* | |
| AwardXPManual | |
| FundAdd *(only if Mode = split)* | |
| SellItem *(only if Mode = split)* | |
| FundWithdraw | |

¹ AwardXP still needs a selection (defeated NPCs + PCs together) — it's
listed here for the reminder, not because it's an exception.

### Suggested Quickbar picks

For fastest access during a live session, the highest-traffic five are
probably: **Damage, Heal, AwardXP, LootIndividual, FundBalance** — those
cover the moment-to-moment combat loop. The rest (import, hoard, sell,
manual awards, table building) tend to happen between sessions or during
prep, where typing the full command isn't as costly.

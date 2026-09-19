/*
 * Loot & Coin Tracker
 * -----------------------------------------------------------------
 * DMG-accurate mechanical data (dice formulas, d100 ranges, which
 * lettered Magic Item Table each hoard result points to) is hardcoded
 * below. Flavor content — the specific named gem/art object lists —
 * is intentionally NOT included (that's WotC's creative compilation,
 * not mechanics); results just report a count and value tier instead
 * (e.g. "2d6 gems worth 10gp each").
 *
 * Magic item content lives in Rollable Tables YOU build — via
 * !import-loot-table (from a handout, e.g. NotebookLM-sourced lists)
 * or by dragging Compendium items onto a table yourself. Name your
 * tables to match: "Magic Item Table A" through "Magic Item Table I"
 * for hoard auto-rolling to find them; any other name works fine for
 * !roll-loot-table custom draws.
 *
 * Currency support: Party Fund (shared) always works. Per-PC split now
 * also supports Beacon PCs — Beacon currency field names haven't been
 * individually probed the way PC XP was, but testing has shown Beacon
 * otherwise mirrors Classic field-for-field wherever it's been checked
 * (XP and currency specifically), so this assumes the same parity and
 * reads/writes cp/sp/ep/gp/pp via getSheetItem/setSheetItem using the
 * same names as Classic.
 *
 * NPC challenge-rating lookups (for !loot-individual) stay Classic
 * only — there are no Beacon NPCs in the game yet to confirm a
 * getSheetItem field-name guess against, so this doesn't extend the
 * parity assumption there the way it does for PC currency.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental (needed for the Beacon PC currency branch; harmless
 * for Classic).
 *
 * COMMANDS:
 *
 *   !loot-individual|<shared|split>
 *     Select Classic NPC token(s) with a challenge rating set (for
 *     split, also select PC token(s), Classic or Beacon). Rolls
 *     Individual Treasure once per NPC based on its own CR, sums the
 *     coin totals, and applies them.
 *
 *   !loot-hoard|<tier>|<shared|split>|<optional numRolls>
 *     tier is one of: 0-4, 5-10, 11-16, 17+
 *     Rolls a Treasure Hoard (base coins + gems/art + magic item table
 *     instructions). numRolls defaults to 1 — DMG recommends 2+ for
 *     legendary/lair hoards. Coins are applied automatically; gems/art
 *     value and magic items are reported but NOT auto-added to
 *     currency (they're physical loot — use !sell-item once the party
 *     actually sells them).
 *
 *   !fund-add|<amount>|<shared|split>|<optional note>|<optional denom>
 *     Manual coin award (quest pay, trade goods, etc). denom is one of
 *     cp/sp/ep/gp/pp, case-insensitive — defaults to gp if omitted, so
 *     any existing macro or command still works unchanged.
 *
 *   !fund-withdraw|<amount>|<optional note>|<optional denom>
 *     Select recipient PC token(s). Debits <amount> of <denom> (default
 *     gp) from the existing Party Fund balance and credits it to the
 *     selected PC(s) — for "the party agrees Bob gets 500gp from the
 *     treasury" scenarios. Different from split mode: split only ever
 *     distributes NEW coin, this pulls from money already saved up.
 *     Fails cleanly if Party Fund doesn't have enough of that denom.
 *
 *   !fund-balance
 *     Whispers the Party Fund's current cp/sp/ep/gp/pp totals.
 *
 *   !roll-loot-table|<Table Name>|<optional count>
 *     Rolls on any Rollable Table by name (weighted by tableitem
 *     weight), count times (default 1). Item names formatted as
 *     "Name | value" have their value parsed and reported.
 *
 *   !sell-item|<value>|<optional item name>|<shared|split>|<optional denom>
 *     Converts a value into currency (denom defaults to gp), applied to
 *     fund or split. No unit conversion happens — <value> is taken
 *     directly in whichever denom you specify.
 *
 *   !import-loot-table|<Handout Name>|<Table Name>
 *     Builds/updates a Rollable Table from a handout. Expected format,
 *     one item per line:  Item Name | weight | value
 *     (weight and value both optional — default weight 1, no value).
 *     Re-running on an existing table name replaces its contents
 *     rather than duplicating rows.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;

    if (msg.content.indexOf("!loot-individual") === 0) { handleLootIndividual(msg); return; }
    if (msg.content.indexOf("!loot-hoard") === 0) { handleLootHoard(msg); return; }
    if (msg.content.indexOf("!fund-withdraw") === 0) { handleFundWithdraw(msg); return; }
    if (msg.content.indexOf("!fund-add") === 0) { handleFundAdd(msg); return; }
    if (msg.content.indexOf("!fund-balance") === 0) { handleFundBalance(msg); return; }
    if (msg.content.indexOf("!roll-loot-table") === 0) { handleRollLootTable(msg); return; }
    if (msg.content.indexOf("!sell-item") === 0) { handleSellItem(msg); return; }
    if (msg.content.indexOf("!import-loot-table") === 0) { handleImportLootTable(msg); return; }
});

// ============================================================
// Dice helpers
// ============================================================

function rollDie(sides) { return Math.floor(Math.random() * sides) + 1; }
function rollDice(n, sides) {
    var total = 0;
    for (var i = 0; i < n; i++) total += rollDie(sides);
    return total;
}
function rollFormula(f) { return rollDice(f.n, f.d) * (f.mult || 1); }
function rollD100() { return rollDie(100); }
function findRangeRow(rows, roll) {
    for (var i = 0; i < rows.length; i++) {
        if (roll >= rows[i].min && roll <= rows[i].max) return rows[i];
    }
    return null;
}

// ============================================================
// CR helpers
// ============================================================

function parseCR(crStr) {
    if (!crStr) return null;
    crStr = crStr.toString().trim();
    if (crStr.indexOf("/") !== -1) {
        var parts = crStr.split("/");
        return parseFloat(parts[0]) / parseFloat(parts[1]);
    }
    var val = parseFloat(crStr);
    return isNaN(val) ? null : val;
}
function tierForCR(cr) {
    if (cr === null || isNaN(cr)) return null;
    if (cr <= 4) return "0-4";
    if (cr <= 10) return "5-10";
    if (cr <= 16) return "11-16";
    return "17+";
}

// ============================================================
// DMG mechanical data
// ============================================================

var INDIVIDUAL_TREASURE = {
    "0-4": [
        { min: 1, max: 30, coins: { cp: { n: 5, d: 6, mult: 1 } } },
        { min: 31, max: 60, coins: { sp: { n: 4, d: 6, mult: 1 } } },
        { min: 61, max: 70, coins: { ep: { n: 3, d: 6, mult: 1 } } },
        { min: 71, max: 95, coins: { gp: { n: 3, d: 6, mult: 1 } } },
        { min: 96, max: 100, coins: { pp: { n: 1, d: 6, mult: 1 } } }
    ],
    "5-10": [
        { min: 1, max: 30, coins: { cp: { n: 4, d: 6, mult: 100 }, ep: { n: 1, d: 6, mult: 10 } } },
        { min: 31, max: 60, coins: { sp: { n: 6, d: 6, mult: 10 }, gp: { n: 2, d: 6, mult: 10 } } },
        { min: 61, max: 70, coins: { ep: { n: 1, d: 6, mult: 100 }, gp: { n: 2, d: 6, mult: 10 } } },
        { min: 71, max: 95, coins: { gp: { n: 4, d: 6, mult: 10 } } },
        { min: 96, max: 100, coins: { gp: { n: 2, d: 6, mult: 10 }, pp: { n: 3, d: 6, mult: 1 } } }
    ],
    "11-16": [
        { min: 1, max: 20, coins: { sp: { n: 4, d: 6, mult: 100 }, gp: { n: 1, d: 6, mult: 100 } } },
        { min: 21, max: 35, coins: { ep: { n: 1, d: 6, mult: 100 }, gp: { n: 1, d: 6, mult: 100 } } },
        { min: 36, max: 75, coins: { gp: { n: 2, d: 6, mult: 100 }, pp: { n: 1, d: 6, mult: 10 } } },
        { min: 76, max: 100, coins: { gp: { n: 2, d: 6, mult: 100 }, pp: { n: 2, d: 6, mult: 10 } } }
    ],
    "17+": [
        { min: 1, max: 15, coins: { ep: { n: 2, d: 6, mult: 1000 }, gp: { n: 8, d: 6, mult: 100 } } },
        { min: 16, max: 55, coins: { gp: { n: 1, d: 6, mult: 1000 }, pp: { n: 1, d: 6, mult: 100 } } },
        { min: 56, max: 100, coins: { gp: { n: 1, d: 6, mult: 1000 }, pp: { n: 2, d: 6, mult: 100 } } }
    ]
};

// magic: array of [tableLetter, n, d] — d === null means a fixed count of n ("roll once" -> [letter,1,null])
var HOARD_TABLES = {
    "0-4": {
        coins: { cp: { n: 6, d: 6, mult: 100 }, sp: { n: 3, d: 6, mult: 100 }, gp: { n: 2, d: 6, mult: 10 } },
        rows: [
            { min: 1, max: 6, item: null, magic: [] },
            { min: 7, max: 16, item: { type: "gems", n: 2, d: 6, value: 10 }, magic: [] },
            { min: 17, max: 26, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [] },
            { min: 27, max: 36, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [] },
            { min: 37, max: 44, item: { type: "gems", n: 2, d: 6, value: 10 }, magic: [["A", 1, 6]] },
            { min: 45, max: 52, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["A", 1, 6]] },
            { min: 53, max: 60, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [["A", 1, 6]] },
            { min: 61, max: 65, item: { type: "gems", n: 2, d: 6, value: 10 }, magic: [["B", 1, 4]] },
            { min: 66, max: 70, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["B", 1, 4]] },
            { min: 71, max: 75, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [["B", 1, 4]] },
            { min: 76, max: 78, item: { type: "gems", n: 2, d: 6, value: 10 }, magic: [["C", 1, 4]] },
            { min: 79, max: 80, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["C", 1, 4]] },
            { min: 81, max: 85, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [["C", 1, 4]] },
            { min: 86, max: 92, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["F", 1, 4]] },
            { min: 93, max: 97, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [["F", 1, 4]] },
            { min: 98, max: 99, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["G", 1, null]] },
            { min: 100, max: 100, item: { type: "gems", n: 2, d: 6, value: 50 }, magic: [["G", 1, null]] }
        ]
    },
    "5-10": {
        coins: { cp: { n: 2, d: 6, mult: 100 }, sp: { n: 2, d: 6, mult: 1000 }, gp: { n: 6, d: 6, mult: 100 }, pp: { n: 3, d: 6, mult: 10 } },
        rows: [
            { min: 1, max: 4, item: null, magic: [] },
            { min: 5, max: 10, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [] },
            { min: 11, max: 16, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [] },
            { min: 17, max: 22, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [] },
            { min: 23, max: 28, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [] },
            { min: 29, max: 32, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["A", 1, 6]] },
            { min: 33, max: 36, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [["A", 1, 6]] },
            { min: 37, max: 40, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["A", 1, 6]] },
            { min: 41, max: 44, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["A", 1, 6]] },
            { min: 45, max: 49, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["B", 1, 4]] },
            { min: 50, max: 54, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [["B", 1, 4]] },
            { min: 55, max: 59, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["B", 1, 4]] },
            { min: 60, max: 63, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["B", 1, 4]] },
            { min: 64, max: 66, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["C", 1, 4]] },
            { min: 67, max: 69, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [["C", 1, 4]] },
            { min: 70, max: 72, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["C", 1, 4]] },
            { min: 73, max: 74, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["C", 1, 4]] },
            { min: 75, max: 76, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["D", 1, null]] },
            { min: 77, max: 78, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [["D", 1, null]] },
            { min: 79, max: 79, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["D", 1, null]] },
            { min: 80, max: 80, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["D", 1, null]] },
            { min: 81, max: 84, item: { type: "art", n: 2, d: 4, value: 25 }, magic: [["F", 1, 4]] },
            { min: 85, max: 88, item: { type: "gems", n: 3, d: 6, value: 50 }, magic: [["F", 1, 4]] },
            { min: 89, max: 91, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["F", 1, 4]] },
            { min: 92, max: 94, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["F", 1, 4]] },
            { min: 95, max: 96, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["G", 1, 4]] },
            { min: 97, max: 98, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["G", 1, 6]] },
            { min: 99, max: 99, item: { type: "gems", n: 3, d: 6, value: 100 }, magic: [["H", 1, null]] },
            { min: 100, max: 100, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["H", 1, null]] }
        ]
    },
    "11-16": {
        coins: { gp: { n: 4, d: 6, mult: 1000 }, pp: { n: 5, d: 6, mult: 100 } },
        rows: [
            { min: 1, max: 3, item: null, magic: [] },
            { min: 4, max: 6, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [] },
            { min: 7, max: 10, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [] },
            { min: 11, max: 12, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [] },
            { min: 13, max: 15, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [] },
            { min: 16, max: 19, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["A", 1, 4], ["B", 1, 6]] },
            { min: 20, max: 23, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["A", 1, 4], ["B", 1, 6]] },
            { min: 24, max: 26, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["A", 1, 4], ["B", 1, 6]] },
            { min: 27, max: 29, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["A", 1, 4], ["B", 1, 6]] },
            { min: 30, max: 35, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["C", 1, 6]] },
            { min: 36, max: 40, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["C", 1, 6]] },
            { min: 41, max: 45, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["C", 1, 6]] },
            { min: 46, max: 50, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["C", 1, 6]] },
            { min: 51, max: 54, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["D", 1, 4]] },
            { min: 55, max: 58, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["D", 1, 4]] },
            { min: 59, max: 62, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["D", 1, 4]] },
            { min: 63, max: 66, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["D", 1, 4]] },
            { min: 67, max: 68, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["E", 1, null]] },
            { min: 69, max: 70, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["E", 1, null]] },
            { min: 71, max: 72, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["E", 1, null]] },
            { min: 73, max: 74, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["E", 1, null]] },
            { min: 75, max: 76, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["F", 1, null], ["G", 1, 4]] },
            { min: 77, max: 78, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["F", 1, null], ["G", 1, 4]] },
            { min: 79, max: 80, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["F", 1, null], ["G", 1, 4]] },
            { min: 81, max: 82, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["F", 1, null], ["G", 1, 4]] },
            { min: 83, max: 85, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["H", 1, 4]] },
            { min: 86, max: 88, item: { type: "art", n: 2, d: 4, value: 750 }, magic: [["H", 1, 4]] },
            { min: 89, max: 90, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["H", 1, 4]] },
            { min: 91, max: 92, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["H", 1, 4]] },
            { min: 93, max: 94, item: { type: "art", n: 2, d: 4, value: 250 }, magic: [["I", 1, null]] },
            { min: 95, max: 96, item: { type: "gems", n: 3, d: 6, value: 500 }, magic: [["I", 1, null]] },
            { min: 97, max: 98, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["I", 1, null]] },
            { min: 99, max: 100, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["I", 1, null]] }
        ]
    },
    "17+": {
        coins: { gp: { n: 12, d: 6, mult: 1000 }, pp: { n: 8, d: 6, mult: 1000 } },
        rows: [
            { min: 1, max: 2, item: null, magic: [] },
            { min: 3, max: 5, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["C", 1, 8]] },
            { min: 6, max: 8, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["C", 1, 8]] },
            { min: 9, max: 11, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["C", 1, 8]] },
            { min: 12, max: 14, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["C", 1, 8]] },
            { min: 15, max: 22, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["D", 1, 6]] },
            { min: 23, max: 30, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["D", 1, 6]] },
            { min: 31, max: 38, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["D", 1, 6]] },
            { min: 39, max: 46, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["D", 1, 6]] },
            { min: 47, max: 52, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["E", 1, 6]] },
            { min: 53, max: 58, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["E", 1, 6]] },
            { min: 59, max: 63, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["E", 1, 6]] },
            { min: 64, max: 68, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["E", 1, 6]] },
            { min: 69, max: 69, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["G", 1, 4]] },
            { min: 70, max: 70, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["G", 1, 4]] },
            { min: 71, max: 71, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["G", 1, 4]] },
            { min: 72, max: 72, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["G", 1, 4]] },
            { min: 73, max: 74, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["H", 1, 4]] },
            { min: 75, max: 76, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["H", 1, 4]] },
            { min: 77, max: 78, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["H", 1, 4]] },
            { min: 79, max: 80, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["H", 1, 4]] },
            { min: 81, max: 85, item: { type: "gems", n: 3, d: 6, value: 1000 }, magic: [["I", 1, 4]] },
            { min: 86, max: 90, item: { type: "art", n: 1, d: 10, value: 2500 }, magic: [["I", 1, 4]] },
            { min: 91, max: 95, item: { type: "art", n: 1, d: 4, value: 7500 }, magic: [["F", 1, null], ["G", 1, 4]] },
            { min: 96, max: 100, item: { type: "gems", n: 1, d: 8, value: 5000 }, magic: [["I", 1, 4]] }
        ]
    }
};

// ============================================================
// Roll evaluation
// ============================================================

function rollIndividualTreasure(tier) {
    var table = INDIVIDUAL_TREASURE[tier];
    var roll = rollD100();
    var row = findRangeRow(table, roll);
    var coins = {};
    if (row && row.coins) {
        for (var denom in row.coins) {
            coins[denom] = rollFormula(row.coins[denom]);
        }
    }
    return { roll: roll, coins: coins };
}

function rollHoard(tier) {
    var table = HOARD_TABLES[tier];
    var coins = {};
    for (var denom in table.coins) {
        coins[denom] = rollFormula(table.coins[denom]);
    }
    var d100roll = rollD100();
    var row = findRangeRow(table.rows, d100roll);
    var itemResult = null;
    var magicResults = [];
    if (row && row.item) {
        var count = rollDice(row.item.n, row.item.d);
        itemResult = { type: row.item.type, count: count, valueEach: row.item.value, totalValue: count * row.item.value };
    }
    if (row && row.magic && row.magic.length > 0) {
        row.magic.forEach(function(m) {
            var letter = m[0], n = m[1], d = m[2];
            var times = (d === null) ? n : rollDice(n, d);
            magicResults.push({ table: letter, times: times });
        });
    }
    return { d100roll: d100roll, coins: coins, item: itemResult, magic: magicResults };
}

// ============================================================
// Currency helpers — Party Fund (shared) and per-PC split
// ============================================================

var DENOMS = ["cp", "sp", "ep", "gp", "pp"];

// Normalizes an optional trailing denomination argument (case-insensitive)
// to one of DENOMS. Missing/blank defaults to "gp" — this keeps every
// existing macro and typed command working unchanged, since !fund-add,
// !fund-withdraw, and !sell-item used to be gp-only. Returns null if a
// value was given but isn't a real denomination, so callers can reject it
// with a clear error instead of silently treating it as gp.
function normalizeDenom(raw) {
    if (raw === undefined || raw === null || raw.toString().trim() === "") return "gp";
    var d = raw.toString().trim().toLowerCase();
    return DENOMS.indexOf(d) !== -1 ? d : null;
}

function formatCoins(coins) {
    var parts = [];
    DENOMS.forEach(function(d) {
        if (coins[d]) parts.push(coins[d] + " " + d);
    });
    return parts.length ? parts.join(", ") : "nothing";
}

function getOrCreatePartyFund() {
    var fund = findObjs({ _type: "character", name: "Party Fund" })[0];
    if (!fund) fund = createObj("character", { name: "Party Fund", archived: false });
    return fund;
}

// Roll20's handout.get("notes", cb) can hand back the literal 4-character
// string "null" (not a real null/empty value) for a handout whose notes
// have never been typed into — e.g. one just created fresh via the UI.
// A plain `notes || ""` guard doesn't catch that, since a non-empty
// string is truthy, so the literal word "null" ends up prepended to the
// first entry ever written. This normalizes both that and "undefined"
// (same class of issue) down to a real empty string.
function cleanExistingNotes(notes) {
    if (!notes) return "";
    if (notes === "null" || notes === "undefined") return "";
    return notes;
}

// Appends one line to the "PC Ledger" handout, creating it if it's
// missing — a running transaction history (who/what/when), same
// append pattern as the damage tracker's Scratch Paper log, rather
// than a live current-balance snapshot.
function appendToLedger(line) {
    var handout = findObjs({ _type: "handout", name: "PC Ledger" })[0];
    if (!handout) handout = createObj("handout", { name: "PC Ledger" });

    var timestamp = "";
    try {
        timestamp = "[" + new Date().toLocaleString("en-US", { timeZone: "America/Chicago" }) + "] ";
    } catch (e) {
        // fall back silently if Intl/timezone data isn't available
    }

    handout.get("notes", function(notes) {
        var existing = cleanExistingNotes(notes);
        var updated = existing + (existing ? "<br>" : "") + timestamp + line;
        handout.set("notes", updated);
    });
}

// Appends one entry to the GM-created "Loot Record" handout. Unlike
// appendToLedger (PC Ledger) above, this does NOT auto-create the
// handout if the name doesn't match exactly. That's deliberate: right
// after the "Magic Item Table A" capitalization mismatch, silently
// creating a second handout under a slightly different name than the
// one you're actually looking at would just reproduce the same class
// of bug for a different feature. Returns true if "Loot Record" was
// found and the write was scheduled, false if not — the caller is
// responsible for telling the GM the roll wasn't recorded.
function appendToLootRecord(line) {
    var handout = findObjs({ _type: "handout", name: "Loot Record" })[0];
    if (!handout) return false;

    var timestamp = "";
    try {
        timestamp = "[" + new Date().toLocaleString("en-US", { timeZone: "America/Chicago" }) + "] ";
    } catch (e) {
        // fall back silently if Intl/timezone data isn't available
    }

    handout.get("notes", function(notes) {
        var existing = cleanExistingNotes(notes);
        var updated = existing + (existing ? "<br><br>" : "") + timestamp + line;
        handout.set("notes", updated);
    });
    return true;
}

// Reads/writes one currency denomination on a character, transparently
// handling both Classic (flat attribute) and Beacon (getSheetItem/
// setSheetItem) sheets. Same denom names (cp/sp/ep/gp/pp) are assumed
// to work on both — unconfirmed by direct probing, but testing has
// shown Beacon otherwise mirrors Classic field-for-field, same as it
// did for PC XP, so this follows that same assumption. Takes the full
// `character` object (not just an id) so it can tell which path to use.
async function addCurrencyAttr(character, denom, amount) {
    if (isBeaconCharacter(character)) {
        var beaconCur = await getSheetItem(character.id, denom);
        beaconCur = parseInt(beaconCur, 10) || 0;
        var beaconNewVal = beaconCur + amount;
        await setSheetItem(character.id, denom, beaconNewVal);
        return beaconNewVal;
    }

    var attr = findObjs({ _type: "attribute", _characterid: character.id, name: denom })[0];
    var cur = attr ? (parseInt(attr.get("current"), 10) || 0) : 0;
    var newVal = cur + amount;
    if (attr) {
        attr.set("current", newVal.toString());
    } else {
        createObj("attribute", { characterid: character.id, name: denom, current: newVal.toString() });
    }
    return newVal;
}

async function applyCurrencyShared(coins) {
    // Party Fund is always a plain createObj() character with no sheet UI
    // ever opened on it, so it never picks up a "store" attribute — this
    // stays on the Classic/flat-attribute path via addCurrencyAttr regardless
    // of which sheet is the game's default.
    var fund = getOrCreatePartyFund();
    var newTotals = {};
    for (var i = 0; i < DENOMS.length; i++) {
        var d = DENOMS[i];
        if (coins[d]) newTotals[d] = await addCurrencyAttr(fund, d, coins[d]);
    }
    return { mode: "shared", target: "Party Fund", newTotals: newTotals };
}

async function applyCurrencySplit(coins, pcCharacters) {
    var count = pcCharacters.length;
    var perPC = {};
    var remainder = {};
    DENOMS.forEach(function(d) {
        if (coins[d]) {
            perPC[d] = Math.floor(coins[d] / count);
            remainder[d] = coins[d] - perPC[d] * count;
        }
    });

    var results = [];
    for (var p = 0; p < pcCharacters.length; p++) {
        var character = pcCharacters[p];
        var newTotals = {};
        for (var d2 = 0; d2 < DENOMS.length; d2++) {
            var denom = DENOMS[d2];
            if (perPC[denom]) newTotals[denom] = await addCurrencyAttr(character, denom, perPC[denom]);
        }
        results.push({ name: character.get("name"), newTotals: newTotals });
    }
    return { mode: "split", each: perPC, remainder: remainder, results: results };
}

// Beacon = has a "store" attribute (serialized state blob). Classic
// characters never have this.
function isBeaconCharacter(character) {
    return !!findObjs({ _type: "attribute", _characterid: character.id, name: "store" })[0];
}

// NPC detection: Classic uses a flat "npc" attribute (1/0). Beacon uses
// the "appState" probe confirmed working in the XP tracker.
async function isNpcCharacter(character, isBeacon) {
    if (isBeacon) {
        try {
            var appState = await getSheetItem(character.id, "appState");
            return appState === "npc";
        } catch (e) {
            return false;
        }
    }
    var npcAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "npc" })[0];
    return !!npcAttr && npcAttr.get("current") === "1";
}

// Reads a character's challenge rating (raw string, or null if unset).
// Classic only for now — there are no Beacon NPCs in the game to test
// a getSheetItem field-name guess against, so this stays conservative
// rather than guessing (unlike PC currency below, where testing has
// already confirmed the parity assumption holds).
async function getChallengeRating(character) {
    if (isBeaconCharacter(character)) return null;
    var crAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "npc_challenge" })[0];
    return crAttr ? crAttr.get("current") : null;
}

async function classifySelection(selected) {
    var npcs = [], pcs = [];
    for (var i = 0; i < selected.length; i++) {
        var token = getObj("graphic", selected[i]._id);
        if (!token) continue;
        var character = getObj("character", token.get("represents"));
        if (!character) continue;

        var beacon = isBeaconCharacter(character);
        var npc = await isNpcCharacter(character, beacon);

        if (npc) npcs.push(character);
        else pcs.push(character);
    }
    return { npcs: npcs, pcs: pcs };
}

// ============================================================
// !loot-individual|<shared|split>
// ============================================================

async function handleLootIndividual(msg) {
    if (!msg.selected || msg.selected.length === 0) {
        sendChat("Loot Tracker", "/w gm Select the defeated NPC token(s) first (and PC tokens too if using split mode), then run !loot-individual|shared or !loot-individual|split.");
        return;
    }

    var args = msg.content.split("|");
    var mode = args[1] ? args[1].trim().toLowerCase() : "shared";
    if (mode !== "shared" && mode !== "split") {
        sendChat("Loot Tracker", "/w gm Usage: <code>!loot-individual|shared</code> or <code>!loot-individual|split</code>");
        return;
    }

    var classified = await classifySelection(msg.selected);
    if (classified.npcs.length === 0) {
        sendChat("Loot Tracker", "/w gm No NPC tokens with a challenge rating found in your selection.");
        return;
    }
    if (mode === "split" && classified.pcs.length === 0) {
        sendChat("Loot Tracker", "/w gm Split mode needs at least one PC token selected too.");
        return;
    }

    var totalCoins = {};
    var rollLines = [];

    for (var ni = 0; ni < classified.npcs.length; ni++) {
        var npc = classified.npcs[ni];
        var crRaw = await getChallengeRating(npc);
        var cr = crRaw !== null ? parseCR(crRaw) : null;
        var tier = tierForCR(cr);
        if (!tier) {
            rollLines.push(npc.get("name") + ": no valid CR found, skipped");
            continue;
        }
        var result = rollIndividualTreasure(tier);
        DENOMS.forEach(function(d) {
            if (result.coins[d]) totalCoins[d] = (totalCoins[d] || 0) + result.coins[d];
        });
        rollLines.push(npc.get("name") + " (CR " + crRaw + ", tier " + tier + "): d100=" + result.roll + " -> " + formatCoins(result.coins));
    }

    if (Object.keys(totalCoins).length === 0) {
        sendChat("Loot Tracker", "/w gm " + rollLines.join("<br>") + "<br>No coins generated.");
        return;
    }

    var applyResult = (mode === "shared") ? await applyCurrencyShared(totalCoins) : await applyCurrencySplit(totalCoins, classified.pcs);

    var gmMsg = "Individual Treasure rolls:<br>" + rollLines.join("<br>") + "<br>Total: " + formatCoins(totalCoins);
    if (mode === "shared") {
        gmMsg += "<br>Added to Party Fund. New totals: " + formatCoins(applyResult.newTotals);
    } else {
        gmMsg += "<br>Split " + classified.pcs.length + " ways (" + formatCoins(applyResult.each) + " each";
        var remainderStr = formatCoins(applyResult.remainder);
        if (remainderStr !== "nothing") gmMsg += ", " + remainderStr + " left over — not distributed";
        gmMsg += ")<br>" + applyResult.results.map(function(r) { return r.name + ": " + formatCoins(r.newTotals) + " added"; }).join("<br>");
    }
    sendChat("Loot Tracker", "/w gm " + gmMsg);
    appendToLedger(gmMsg);

    var searchedNames = classified.npcs.map(function(n) { return n.get("name"); }).join(", ");
    sendChat("Loot Tracker", "💰 Searching " + searchedNames + " turns up " + formatCoins(totalCoins) + "!");
}

// ============================================================
// !loot-hoard|<tier>|<shared|split>|<optional numRolls>
// ============================================================

async function handleLootHoard(msg) {
    var args = msg.content.split("|");
    var tier = args[1] ? args[1].trim() : null;
    var mode = args[2] ? args[2].trim().toLowerCase() : "shared";
    var numRolls = args[3] ? parseInt(args[3], 10) : 1;

    if (!HOARD_TABLES[tier]) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!loot-hoard|tier|shared or split|optional numRolls</code> — tier must be one of: 0-4, 5-10, 11-16, 17+");
        return;
    }
    if (mode !== "shared" && mode !== "split") {
        sendChat("Loot Tracker", "/w gm mode must be 'shared' or 'split'.");
        return;
    }
    if (isNaN(numRolls) || numRolls < 1) numRolls = 1;

    var pcs = [];
    if (mode === "split") {
        if (!msg.selected || msg.selected.length === 0) {
            sendChat("Loot Tracker", "/w gm Split mode needs PC token(s) selected.");
            return;
        }
        var classified = await classifySelection(msg.selected);
        if (classified.pcs.length === 0) {
            sendChat("Loot Tracker", "/w gm No PC tokens found in your selection.");
            return;
        }
        pcs = classified.pcs;
    }

    var totalCoins = {};
    var itemLines = [];
    var magicLines = [];

    for (var r = 0; r < numRolls; r++) {
        var result = rollHoard(tier);
        DENOMS.forEach(function(d) {
            if (result.coins[d]) totalCoins[d] = (totalCoins[d] || 0) + result.coins[d];
        });

        if (result.item) {
            itemLines.push(result.item.count + "x " + result.item.type + " worth " + result.item.valueEach +
                "gp each (" + result.item.totalValue + "gp total)");
        }

        result.magic.forEach(function(m) {
            var tableName = "Magic Item Table " + m.table;
            var table = findTableByName(tableName);
            if (!table) {
                magicLines.push("Roll " + m.times + "x on " + tableName + " — table not found (create a Rollable Table named \"" + tableName + "\" to enable auto-rolling)");
                return;
            }
            var rolled = [];
            for (var t = 0; t < m.times; t++) {
                var item = weightedRollOnTable(table);
                if (item) rolled.push(parseTableItemName(item.get("name")).name);
            }
            magicLines.push(tableName + " x" + m.times + ": " + (rolled.length ? rolled.join(", ") : "(table has no items)"));
        });
    }

    var applyResult = (mode === "shared") ? await applyCurrencyShared(totalCoins) : await applyCurrencySplit(totalCoins, pcs);

    var gmMsg = "Treasure Hoard (CR " + tier + ", " + numRolls + " roll" + (numRolls > 1 ? "s" : "") + "):<br>" +
        "Coins: " + formatCoins(totalCoins) + "<br>";
    if (itemLines.length > 0) gmMsg += "Gems/Art: " + itemLines.join("; ") + "<br>";
    if (magicLines.length > 0) gmMsg += "Magic Items:<br>" + magicLines.join("<br>") + "<br>";
    if (mode === "shared") {
        gmMsg += "Coins added to Party Fund. New totals: " + formatCoins(applyResult.newTotals);
    } else {
        gmMsg += "Coins split " + pcs.length + " ways (" + formatCoins(applyResult.each) + " each)<br>" +
            applyResult.results.map(function(r) { return r.name + ": " + formatCoins(r.newTotals) + " added"; }).join("<br>");
    }
    sendChat("Loot Tracker", "/w gm " + gmMsg);
    appendToLedger(gmMsg);

    sendChat("Loot Tracker", "🏆 The hoard yields " + formatCoins(totalCoins) +
        (itemLines.length > 0 ? ", plus valuables" : "") +
        (magicLines.length > 0 ? ", plus magic items" : "") + "!");
}

// ============================================================
// !fund-add|<gp>|<shared|split>|<optional note>
// ============================================================

async function handleFundAdd(msg) {
    var args = msg.content.split("|");
    var amount = parseInt(args[1], 10);
    var mode = args[2] ? args[2].trim().toLowerCase() : "shared";
    var note = args[3] ? args[3].trim() : "";
    var denom = normalizeDenom(args[4]);

    if (isNaN(amount) || amount <= 0) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!fund-add|amount|shared or split|optional note|optional denom (cp/sp/ep/gp/pp, default gp)</code>");
        return;
    }
    if (mode !== "shared" && mode !== "split") {
        sendChat("Loot Tracker", "/w gm mode must be 'shared' or 'split'.");
        return;
    }
    if (!denom) {
        sendChat("Loot Tracker", "/w gm Unrecognized denomination — use one of: cp, sp, ep, gp, pp.");
        return;
    }

    var coins = {};
    coins[denom] = amount;
    var pcs = [];
    if (mode === "split") {
        if (!msg.selected || msg.selected.length === 0) {
            sendChat("Loot Tracker", "/w gm Split mode needs PC token(s) selected.");
            return;
        }
        var classified = await classifySelection(msg.selected);
        if (classified.pcs.length === 0) {
            sendChat("Loot Tracker", "/w gm No PC tokens found in your selection.");
            return;
        }
        pcs = classified.pcs;
    }

    var applyResult = (mode === "shared") ? await applyCurrencyShared(coins) : await applyCurrencySplit(coins, pcs);

    var gmMsg = "Manual award: " + amount + " " + denom + (note ? " (" + note + ")" : "") + "<br>";
    if (mode === "shared") {
        gmMsg += "Added to Party Fund. New totals: " + formatCoins(applyResult.newTotals);
    } else {
        gmMsg += applyResult.results.map(function(r) { return r.name + ": " + formatCoins(r.newTotals) + " added"; }).join("<br>");
    }
    sendChat("Loot Tracker", "/w gm " + gmMsg);
    appendToLedger(gmMsg);

    sendChat("Loot Tracker", "✨ The party receives " + amount + " " + denom + (note ? " for " + note : "") + "!");
}

// ============================================================
// !fund-balance
// ============================================================

// ============================================================
// !fund-withdraw|<gp>|<optional note>
// -----------------------------------------------------------------
// Unlike !fund-add (which creates new money) or split mode (which
// only ever distributes freshly-generated coin), this DEBITS the
// existing Party Fund balance and credits it to the selected PC(s) —
// for "the party agrees Bob gets 500gp from the treasury" scenarios.
// Select one PC for a direct single-recipient payout, or multiple to
// split the withdrawn amount evenly across them.
// ============================================================

async function handleFundWithdraw(msg) {
    var args = msg.content.split("|");
    var amount = parseInt(args[1], 10);
    var note = args[2] ? args[2].trim() : "";
    var denom = normalizeDenom(args[3]);

    if (isNaN(amount) || amount <= 0) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!fund-withdraw|amount|optional note|optional denom (cp/sp/ep/gp/pp, default gp)</code> — select the recipient PC token(s) first.");
        return;
    }
    if (!denom) {
        sendChat("Loot Tracker", "/w gm Unrecognized denomination — use one of: cp, sp, ep, gp, pp.");
        return;
    }
    if (!msg.selected || msg.selected.length === 0) {
        sendChat("Loot Tracker", "/w gm Select the recipient PC token(s) first.");
        return;
    }

    var classified = await classifySelection(msg.selected);
    if (classified.pcs.length === 0) {
        sendChat("Loot Tracker", "/w gm No PC tokens found in your selection.");
        return;
    }

    var fund = getOrCreatePartyFund();
    var fundAttr = findObjs({ _type: "attribute", _characterid: fund.id, name: denom })[0];
    var fundBalance = fundAttr ? (parseInt(fundAttr.get("current"), 10) || 0) : 0;

    if (amount > fundBalance) {
        sendChat("Loot Tracker", "/w gm Party Fund only has " + fundBalance + " " + denom + " — can't withdraw " + amount + " " + denom + ".");
        return;
    }

    var newFundBalance = await addCurrencyAttr(fund, denom, -amount);
    var coins = {};
    coins[denom] = amount;
    var applyResult = await applyCurrencySplit(coins, classified.pcs);

    var gmMsg = "Withdrawal: " + amount + " " + denom + " from Party Fund" + (note ? " (" + note + ")" : "") + "<br>" +
        "Party Fund: " + fundBalance + " -> " + newFundBalance + " " + denom + "<br>" +
        applyResult.results.map(function(r) { return r.name + ": " + formatCoins(r.newTotals) + " added"; }).join("<br>");
    sendChat("Loot Tracker", "/w gm " + gmMsg);
    appendToLedger(gmMsg);

    var recipientNames = classified.pcs.map(function(p) { return p.get("name"); }).join(", ");
    sendChat("Loot Tracker", "💸 " + recipientNames + " withdraw" + (classified.pcs.length === 1 ? "s" : "") +
        " " + amount + " " + denom + " from the party fund" + (note ? " for " + note : "") + "!");
}

function handleFundBalance(msg) {
    var fund = getOrCreatePartyFund();
    var totals = {};
    DENOMS.forEach(function(d) {
        var attr = findObjs({ _type: "attribute", _characterid: fund.id, name: d })[0];
        totals[d] = attr ? (parseInt(attr.get("current"), 10) || 0) : 0;
    });
    sendChat("Loot Tracker", "/w gm Party Fund balance: " + formatCoins(totals));
}

// ============================================================
// !roll-loot-table|<Table Name>|<optional count>
// ============================================================

function findTableByName(name) {
    return findObjs({ _type: "rollabletable", name: name })[0];
}

function weightedRollOnTable(table) {
    var items = findObjs({ _type: "tableitem", _rollabletableid: table.id });
    if (items.length === 0) return null;
    var totalWeight = 0;
    items.forEach(function(item) {
        var w = parseInt(item.get("weight"), 10);
        totalWeight += (isNaN(w) || w < 1) ? 1 : w;
    });
    var roll = Math.random() * totalWeight;
    var cumulative = 0;
    for (var i = 0; i < items.length; i++) {
        var w = parseInt(items[i].get("weight"), 10);
        w = (isNaN(w) || w < 1) ? 1 : w;
        cumulative += w;
        if (roll < cumulative) return items[i];
    }
    return items[items.length - 1];
}

// Item names can encode a sellable value as "Name | value" (e.g. "Potion of Healing | 50")
function parseTableItemName(rawName) {
    var parts = rawName.split("|");
    var valueRaw = parts[1] ? parseInt(parts[1].trim(), 10) : NaN;
    return { name: parts[0].trim(), value: isNaN(valueRaw) ? null : valueRaw };
}

function handleRollLootTable(msg) {
    var args = msg.content.split("|");
    var tableName = args[1] ? args[1].trim() : null;
    var count = args[2] ? parseInt(args[2], 10) : 1;
    if (isNaN(count) || count < 1) count = 1;

    if (!tableName) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!roll-loot-table|Table Name|optional count</code>");
        return;
    }

    var table = findTableByName(tableName);
    if (!table) {
        sendChat("Loot Tracker", "/w gm Could not find a Rollable Table named: <i>" + tableName + "</i>");
        return;
    }

    var results = [];
    for (var i = 0; i < count; i++) {
        var item = weightedRollOnTable(table);
        if (item) results.push(parseTableItemName(item.get("name")));
    }

    if (results.length === 0) {
        sendChat("Loot Tracker", "/w gm " + tableName + " has no items to roll.");
        return;
    }

    var lines = results.map(function(r) { return "&bull; " + r.name + (r.value !== null ? " (worth " + r.value + "gp)" : ""); });

    sendChat("Loot Tracker", "🎲 Rolling on " + tableName + ":<br>" + lines.join("<br>"));

    var recordEntry = (msg.who ? msg.who + " rolled" : "Rolled") + " on <b>" + tableName + "</b>" +
        (count > 1 ? " (x" + count + ")" : "") + ":<br>" + lines.join("<br>");
    var recorded = appendToLootRecord(recordEntry);
    if (!recorded) {
        sendChat("Loot Tracker", "/w gm Note: no handout named exactly \"Loot Record\" was found, so this roll was NOT recorded. Check the handout's exact name (case/spacing) and try again, or rename it to match.");
    }
}

// ============================================================
// !sell-item|<value>|<optional item name>|<shared|split>
// ============================================================

async function handleSellItem(msg) {
    var args = msg.content.split("|");
    var value = parseInt(args[1], 10);
    var itemName = args[2] ? args[2].trim() : "";
    var mode = args[3] ? args[3].trim().toLowerCase() : "shared";
    var denom = normalizeDenom(args[4]);

    if (isNaN(value) || value <= 0) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!sell-item|value|optional item name|shared or split|optional denom (cp/sp/ep/gp/pp, default gp)</code>");
        return;
    }
    if (mode !== "shared" && mode !== "split") {
        sendChat("Loot Tracker", "/w gm mode must be 'shared' or 'split'.");
        return;
    }
    if (!denom) {
        sendChat("Loot Tracker", "/w gm Unrecognized denomination — use one of: cp, sp, ep, gp, pp.");
        return;
    }

    var coins = {};
    coins[denom] = value;
    var pcs = [];
    if (mode === "split") {
        if (!msg.selected || msg.selected.length === 0) {
            sendChat("Loot Tracker", "/w gm Split mode needs PC token(s) selected.");
            return;
        }
        var classified = await classifySelection(msg.selected);
        if (classified.pcs.length === 0) {
            sendChat("Loot Tracker", "/w gm No PC tokens found in your selection.");
            return;
        }
        pcs = classified.pcs;
    }

    var applyResult = (mode === "shared") ? await applyCurrencyShared(coins) : await applyCurrencySplit(coins, pcs);

    var gmMsg = "Sold" + (itemName ? " " + itemName : " item") + " for " + value + " " + denom + "<br>";
    if (mode === "shared") {
        gmMsg += "Added to Party Fund. New totals: " + formatCoins(applyResult.newTotals);
    } else {
        gmMsg += applyResult.results.map(function(r) { return r.name + ": " + formatCoins(r.newTotals) + " added"; }).join("<br>");
    }
    sendChat("Loot Tracker", "/w gm " + gmMsg);
    appendToLedger(gmMsg);

    sendChat("Loot Tracker", "💵 The party sells" + (itemName ? " " + itemName : " an item") + " for " + value + " " + denom + "!");
}

// ============================================================
// !import-loot-table|<Handout Name>|<Table Name>
// ============================================================

function handleImportLootTable(msg) {
    var args = msg.content.split("|");
    var handoutName = args[1] ? args[1].trim() : null;
    var tableName = args[2] ? args[2].trim() : null;

    if (!handoutName || !tableName) {
        sendChat("Loot Tracker", "/w gm Usage: <code>!import-loot-table|Handout Name|Table Name</code><br>Handout format, one item per line: <code>Item Name | weight | value</code> (weight and value optional)");
        return;
    }

    var handout = findObjs({ _type: "handout", name: handoutName })[0];
    if (!handout) {
        sendChat("Loot Tracker", "/w gm Could not find Handout named: <i>" + handoutName + "</i>");
        return;
    }

    handout.get("notes", function(notes) {
        if (!notes) {
            sendChat("Loot Tracker", "/w gm Handout is empty!");
            return;
        }

        var cleanText = notes
            .replace(/\\n/g, "\n")
            .replace(/&lt;br\s*[\/]?&gt;/gi, "\n")
            .replace(/<br\s*[\/]?>/gi, "\n")
            .replace(/<\/p>/gi, "\n")
            .replace(/<\/div>/gi, "\n")
            .replace(/<p[^>]*>/gi, "")
            .replace(/<div[^>]*>/gi, "")
            .replace(/&nbsp;/g, " ")
            .replace(/<[^>]*>/g, "")
            .trim();

        var lines = cleanText.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });

        var table = findTableByName(tableName);
        if (table) {
            // Replace existing items so re-imports update rather than duplicate
            findObjs({ _type: "tableitem", _rollabletableid: table.id }).forEach(function(item) { item.remove(); });
        } else {
            table = createObj("rollabletable", { name: tableName });
        }

        var count = 0;
        lines.forEach(function(line) {
            var parts = line.split("|");
            var name = parts[0].trim();
            var weight = parts[1] ? parseInt(parts[1].trim(), 10) : 1;
            if (isNaN(weight) || weight < 1) weight = 1;
            var value = parts[2] ? parts[2].trim() : null;

            var itemName = value ? (name + " | " + value) : name;
            createObj("tableitem", { name: itemName, rollabletableid: table.id, weight: weight });
            count++;
        });

        sendChat("Loot Tracker", "/w gm Imported " + count + " item(s) into Rollable Table: <b>" + tableName + "</b>");
    });
}

/*
 * NPC Importer — Beacon (D&D 2024 sheet) version
 * ------------------------------------------------
 * Same parsing logic as your original script, but writes using
 * setSheetItem instead of createObj("attribute", ...), because the
 * new "D&D Fifth Edition (5E & 5.5E)" sheet is a Beacon sheet and
 * ignores attributes written the old way.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental (setSheetItem/getSheetItem don't exist on Default).
 *
 * IMPORTANT — the SHEET_PATHS map below is a starting point, not a
 * guarantee. There's no public source for this sheet, so verify every
 * path against your own game using attr-dumper.js before trusting
 * this script's output. Swap in whatever names the dump reveals.
 * The repeating-section paths (traits/actions) are the most likely
 * to need correcting.
 */

// ---- Adjust these to match what attr-dumper.js reveals in your game ----
var SHEET_PATHS = {
    npcToggle: "npc",              // some path that flips the sheet into NPC mode
    ac: "ac",
    hp: "hp",
    hpFormula: "npc_hpformula",
    speed: "npc_speed",
    str: "strength", dex: "dexterity", con: "constitution",
    int: "intelligence", wis: "wisdom", cha: "charisma",
    senses: "npc_senses",
    languages: "npc_languages",
    challenge: "npc_challenge",
    type: "npc_type"
};

on("chat:message", function(msg) {
    if (msg.type !== "api") return;

    if (msg.content.indexOf("!import-npc-text") === 0) {
        var args = msg.content.split("|");
        var handoutName = args[1] ? args[1].trim() : null;

        if (!handoutName) {
            sendChat("NPC Importer", "/w gm Usage: <code>!import-npc-text|Handout Name</code>");
            return;
        }

        var handout = findObjs({ _type: "handout", name: handoutName })[0];
        if (!handout) {
            sendChat("NPC Importer", "/w gm Could not find Handout named: <i>" + handoutName + "</i>");
            return;
        }

        handout.get("notes", function(notes) {
            if (!notes) {
                sendChat("NPC Importer", "/w gm Handout is empty!");
                return;
            }

            var cleanText = notes
                .replace(/&lt;br\s*[\/]?&gt;/gi, "\n")
                .replace(/<br\s*[\/]?>/gi, "\n")
                .replace(/<\/p>/gi, "\n")
                .replace(/<\/div>/gi, "\n")
                .replace(/<p[^>]*>/gi, "")
                .replace(/<div[^>]*>/gi, "")
                .replace(/&nbsp;/g, " ")
                .replace(/<[^>]*>/g, "")
                .trim();

            parseWorkingNPC(cleanText);
        });
    }
});

function parseWorkingNPC(rawText) {
    var lines = rawText.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });
    if (lines.length === 0) return;

    var name = lines[0];

    var character = createObj("character", {
        name: name,
        archived: false
    });
    var charId = character.id;

    // setSheetItem is async but for pure writes you can fire-and-forget —
    // the sheet updates in the background. No need to await each call.
    function setField(path, value) {
        if (value === undefined || value === null || path === undefined) return;
        setSheetItem(charId, path, value);
    }

    setField(SHEET_PATHS.npcToggle, 1);

    var section = "traits";
    var traitRows = [];
    var actionRows = [];

    for (var i = 1; i < lines.length; i++) {
        var line = lines[i];

        if (i === 1 && (line.toLowerCase().includes("humanoid") || line.toLowerCase().includes("gnoll") || line.includes("("))) {
            setField(SHEET_PATHS.type, line);
            continue;
        }

        if (/Armor Class/i.test(line)) {
            var acMatch = line.match(/Armor Class\s+(\d+)/i);
            if (acMatch) setField(SHEET_PATHS.ac, acMatch[1]);
            continue;
        }

        if (/Hit Points/i.test(line)) {
            var hpMatch = line.match(/Hit Points\s+(\d+)\s*\(([^)]+)\)/i);
            if (hpMatch) {
                setField(SHEET_PATHS.hp, hpMatch[1]);
                setSheetItem(charId, SHEET_PATHS.hp, hpMatch[1], "max");
                setField(SHEET_PATHS.hpFormula, hpMatch[2]);
            }
            continue;
        }

        if (/Speed/i.test(line)) {
            var speedStr = line.replace(/^Speed\s*/i, "").trim();
            setField(SHEET_PATHS.speed, speedStr);
            continue;
        }

        if (/STR/i.test(line) && /DEX/i.test(line)) {
            var str = (line.match(/STR\s*(\d+)/i) || [])[1] || "10";
            var dex = (line.match(/DEX\s*(\d+)/i) || [])[1] || "10";
            var con = (line.match(/CON\s*(\d+)/i) || [])[1] || "10";
            var intel = (line.match(/INT\s*(\d+)/i) || [])[1] || "10";
            var wis = (line.match(/WIS\s*(\d+)/i) || [])[1] || "10";
            var cha = (line.match(/CHA\s*(\d+)/i) || [])[1] || "10";

            setField(SHEET_PATHS.str, str);
            setField(SHEET_PATHS.dex, dex);
            setField(SHEET_PATHS.con, con);
            setField(SHEET_PATHS.int, intel);
            setField(SHEET_PATHS.wis, wis);
            setField(SHEET_PATHS.cha, cha);
            continue;
        }

        if (/Senses/i.test(line)) {
            setField(SHEET_PATHS.senses, line.replace(/^Senses\s*/i, "").trim());
            continue;
        }

        if (/Languages/i.test(line)) {
            setField(SHEET_PATHS.languages, line.replace(/^Languages\s*/i, "").trim());
            continue;
        }

        if (/Challenge/i.test(line)) {
            var crMatch = line.match(/Challenge\s*([0-9\/]+)/i);
            if (crMatch) setField(SHEET_PATHS.challenge, crMatch[1]);
            continue;
        }

        if (/^Traits$/i.test(line)) { section = "traits"; continue; }
        if (/^Actions$/i.test(line)) { section = "actions"; continue; }

        var featureMatch = line.match(/^([A-Za-z0-9\s'-]+)\.\s*(.*)/);
        if (featureMatch) {
            var fName = featureMatch[1].trim();
            var fDesc = featureMatch[2].trim();
            if (section === "actions") {
                actionRows.push({ name: fName, description: fDesc });
            } else {
                traitRows.push({ name: fName, description: fDesc });
            }
        }
    }

    // Repeating sections on Beacon sheets are the least documented part
    // of this API. Confirm the real path pattern with attr-dumper.js
    // (add one trait/action by hand, then dump) before trusting this.
    // As a placeholder, this assumes a "repeating_npctrait" / "repeating_npcaction"
    // section that accepts a new row id the same way the legacy sheet did —
    // verify and adjust.
    traitRows.forEach(function(row) {
        var rowId = generateRowID();
        setSheetItem(charId, "repeating_npctrait_" + rowId + "_name", row.name);
        setSheetItem(charId, "repeating_npctrait_" + rowId + "_description", row.description);
    });
    actionRows.forEach(function(row) {
        var rowId = generateRowID();
        setSheetItem(charId, "repeating_npcaction_" + rowId + "_name", row.name);
        setSheetItem(charId, "repeating_npcaction_" + rowId + "_description", row.description);
    });

    sendChat("NPC Importer", "/w gm Rebuilt NPC sheet for: <b>" + name + "</b>! " +
        "Double-check the sheet — if fields are still blank, run !dump-npc-attrs on this " +
        "character and compare against a manually-filled reference NPC.");
}

function generateRowID() {
    return "-" + Math.random().toString(36).substr(2, 9);
}

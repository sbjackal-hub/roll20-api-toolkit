/*
 * NPC Importer — targets an existing, pre-created Classic sheet
 * -----------------------------------------------------------------
 * Sidesteps the dual-sheet "new characters default to the primary
 * sheet" problem entirely by never calling createObj("character").
 * Instead: create one blank NPC on the Classic sheet by hand (where
 * you can explicitly pick the template), link a token to it, then
 * this script overwrites that character's attributes in place.
 *
 * SETUP (one-time per NPC slot):
 *   1. Create a blank Classic (2014) character in the journal.
 *   2. Drop/assign a token linked to it on the map.
 *
 * USAGE:
 *   Select that token, then run:  !import-npc-target|Handout Name
 *
 * Fixes vs. the previous version:
 *   - Skill names now map through a lookup table (matches the real
 *     confirmed attribute names, e.g. "Animal Handling" ->
 *     npc_animal_handling, not npc_animalhandling).
 *   - Saving throws now write the 3-letter ability abbreviation
 *     (npc_str_save, npc_con_save, ...) confirmed from the Test C2
 *     attribute dump, not the full ability name.
 *   - Entry names with a bracket ("Fire Breath (Recharge 5-6).") start
 *     their own row instead of being merged into the entry above.
 *   - The ability line must start with "STR <number>"; saving throw
 *     lines and actions mentioning Strength and Dexterity no longer
 *     reset all six scores to 10.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!import-npc-target") !== 0) return;

    var args = msg.content.split("|");
    var handoutName = args[1] ? args[1].trim() : null;

    if (!handoutName) {
        sendChat("Classic Importer", "/w gm Usage: Select token and type <code>!import-npc-target|Handout Name</code>");
        return;
    }

    if (!msg.selected || msg.selected.length === 0) {
        sendChat("Classic Importer", "/w gm Please select a token connected to an existing Classic NPC sheet first.");
        return;
    }

    var token = getObj("graphic", msg.selected[0]._id);
    if (!token) return;

    var character = getObj("character", token.get("represents"));
    if (!character) {
        sendChat("Classic Importer", "/w gm Selected token does not represent a valid Character sheet.");
        return;
    }

    var handout = findObjs({ _type: "handout", name: handoutName })[0];
    if (!handout) {
        sendChat("Classic Importer", "/w gm Could not find Handout named: <i>" + handoutName + "</i>");
        return;
    }

    handout.get("notes", function(notes) {
        if (!notes) {
            sendChat("Classic Importer", "/w gm Handout is empty!");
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

        populateExistingClassicSheet(character, cleanText);
    });
});

// Ability name -> confirmed 3-letter save attribute stub
var SAVE_STUB = {
    "str": "str", "strength": "str",
    "dex": "dex", "dexterity": "dex",
    "con": "con", "constitution": "con",
    "int": "int", "intelligence": "int",
    "wis": "wis", "wisdom": "wis",
    "cha": "cha", "charisma": "cha"
};

// Skill name -> confirmed attribute stub (underscored, matches the sheet's real fields)
var SKILL_STUB = {
    "acrobatics": "acrobatics",
    "animal handling": "animal_handling",
    "arcana": "arcana",
    "athletics": "athletics",
    "deception": "deception",
    "history": "history",
    "insight": "insight",
    "intimidation": "intimidation",
    "investigation": "investigation",
    "medicine": "medicine",
    "nature": "nature",
    "perception": "perception",
    "performance": "performance",
    "persuasion": "persuasion",
    "religion": "religion",
    "sleight of hand": "sleight_of_hand",
    "stealth": "stealth",
    "survival": "survival"
};

function populateExistingClassicSheet(character, rawText) {
    var lines = rawText.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });
    if (lines.length === 0) return;

    var name = lines[0];
    var charId = character.id;

    function setAttr(attrName, currentVal, maxVal) {
        if (currentVal === undefined || currentVal === null) return;
        var attr = findObjs({ _type: "attribute", _characterid: charId, name: attrName })[0];
        if (attr) {
            attr.set("current", currentVal.toString());
            if (maxVal !== undefined) attr.set("max", maxVal.toString());
        } else {
            createObj("attribute", {
                characterid: charId,
                name: attrName,
                current: currentVal.toString(),
                max: (maxVal !== undefined) ? maxVal.toString() : ""
            });
        }
    }

    // 1. Clear existing repeating traits/actions so re-running doesn't duplicate rows
    var existingAttrs = findObjs({ _type: "attribute", _characterid: charId });
    _.each(existingAttrs, function(attr) {
        var attrName = attr.get("name");
        if (attrName.indexOf("repeating_npctrait_") === 0 || attrName.indexOf("repeating_npcaction_") === 0) {
            attr.remove();
        }
    });

    // 2. Core identifiers
    character.set("name", name);
    setAttr("npc_name", name);
    setAttr("npc", "1");
    setAttr("options-flag", "0");

    var section = "traits";

    // Tracks whichever trait/action row is "open" — any line that doesn't
    // match a known field (like the spell list lines under "Spellcasting.")
    // gets appended to this row's description instead of being dropped.
    var currentRowPrefix = null;
    var currentDesc = "";

    for (var i = 1; i < lines.length; i++) {
        var line = lines[i];

        // Type/Size/Alignment — regex-based on size keyword so it doesn't depend
        // on a specific creature type or the presence of parentheses
        if (i === 1 && /^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b/i.test(line)) {
            setAttr("npc_type", line);
            continue;
        }

        if (/^Armor Class/i.test(line)) {
            var acMatch = line.match(/^Armor Class\s+(\d+)\s*\(?(.*?)\)?$/i);
            if (acMatch) {
                setAttr("npc_ac", acMatch[1]);
                if (acMatch[2]) setAttr("npc_actype", acMatch[2]);
            }
            continue;
        }

        if (/^Hit Points/i.test(line)) {
            var hpMatch = line.match(/^Hit Points\s+(\d+)\s*\(([^)]+)\)/i);
            if (hpMatch) {
                setAttr("hp", hpMatch[1], hpMatch[1]);
                setAttr("npc_hpformula", hpMatch[2]);
            }
            continue;
        }

        if (/^Speed/i.test(line)) {
            setAttr("npc_speed", line.replace(/^Speed\s*/i, "").trim());
            continue;
        }

        // Only "STR 16 (+3) | DEX ..." is the ability line. A looser test (any "str" and "dex" in
        // the line) also caught "Saving Throws Str +6, Dex +3" and actions mentioning "Strength or
        // Dexterity saving throw", resetting every score to 10 and dropping that line.
        if (/^STR\s+\d+/i.test(line) && /\bDEX\s+\d+/i.test(line)) {
            var str = (line.match(/STR\s*(\d+)/i) || [])[1] || "10";
            var dex = (line.match(/DEX\s*(\d+)/i) || [])[1] || "10";
            var con = (line.match(/CON\s*(\d+)/i) || [])[1] || "10";
            var intel = (line.match(/INT\s*(\d+)/i) || [])[1] || "10";
            var wis = (line.match(/WIS\s*(\d+)/i) || [])[1] || "10";
            var cha = (line.match(/CHA\s*(\d+)/i) || [])[1] || "10";

            setAttr("strength", str); setAttr("strength_base", str);
            setAttr("dexterity", dex); setAttr("dexterity_base", dex);
            setAttr("constitution", con); setAttr("constitution_base", con);
            setAttr("intelligence", intel); setAttr("intelligence_base", intel);
            setAttr("wisdom", wis); setAttr("wisdom_base", wis);
            setAttr("charisma", cha); setAttr("charisma_base", cha);
            continue;
        }

        // Saving Throws — e.g. "Saving Throws Con +4, Wis +2, Cha +3"
        if (/^Saving Throws/i.test(line)) {
            var savesText = line.replace(/^Saving Throws\s*/i, "").trim();
            var saveRegex = /([A-Za-z]+)\s*([+-]?\d+)/g;
            var saveMatch;
            while ((saveMatch = saveRegex.exec(savesText)) !== null) {
                var stub = SAVE_STUB[saveMatch[1].toLowerCase()];
                if (!stub) continue;
                setAttr("npc_" + stub + "_save", saveMatch[2]);
                setAttr("npc_" + stub + "_save_flag", "1");
            }
            continue;
        }

        // Skills — e.g. "Skills Perception +5, Animal Handling +3"
        // Parenthetical caveats (situational bonuses) aren't captured numerically.
        if (/^Skills/i.test(line)) {
            var skillsText = line.replace(/^Skills\s*/i, "").trim();
            var skillRegex = /([A-Za-z][A-Za-z ]*?)\s*([+-]?\d+)(?:\s*\([^)]*\))?(?:,|$)/g;
            var skillMatch;
            while ((skillMatch = skillRegex.exec(skillsText)) !== null) {
                var skillStub = SKILL_STUB[skillMatch[1].trim().toLowerCase()];
                if (!skillStub) continue;
                setAttr("npc_" + skillStub, skillMatch[2]);
                setAttr("npc_" + skillStub + "_base", skillMatch[2]);
                setAttr("npc_" + skillStub + "_flag", "1");
            }
            continue;
        }

        if (/^Senses/i.test(line)) {
            setAttr("npc_senses", line.replace(/^Senses\s*/i, "").trim());
            continue;
        }

        if (/^Languages/i.test(line)) {
            setAttr("npc_languages", line.replace(/^Languages\s*/i, "").trim());
            continue;
        }

        if (/^Challenge/i.test(line)) {
            var crMatch = line.match(/^Challenge\s*([0-9\/]+)\s*\(?([\d,]+)?\s*XP\)?/i);
            if (crMatch) {
                setAttr("npc_challenge", crMatch[1]);
                if (crMatch[2]) setAttr("npc_xp", crMatch[2].replace(/,/g, ""));
            }
            continue;
        }

        if (/^Traits$/i.test(line)) { section = "traits"; continue; }
        if (/^Actions$/i.test(line)) { section = "actions"; continue; }
        if (/^Bonus Actions$/i.test(line)) { section = "actions"; continue; }
        if (/^Reactions$/i.test(line)) { section = "actions"; continue; }

        var featureMatch = line.match(/^([A-Z][A-Za-z0-9\s'\u2019\-\u2013\/]*?(?:\s*\([^()]{1,40}\))?)\.\s*(.*)/);
        if (featureMatch) {
            var fName = featureMatch[1].trim();
            var fDesc = featureMatch[2].trim();

            var rowId = "-" + Math.random().toString(36).substr(2, 9);
            var rowPrefix = (section === "actions" ? "repeating_npcaction_" : "repeating_npctrait_") + rowId + "_";

            setAttr(rowPrefix + "name", fName);
            setAttr(rowPrefix + "description", fDesc);

            currentRowPrefix = rowPrefix;
            currentDesc = fDesc;
            continue;
        }

        // Continuation line (e.g. spell list rows under "Spellcasting.") —
        // doesn't match any known field, so it belongs to whichever
        // trait/action is currently open. Append rather than drop it.
        if (currentRowPrefix) {
            currentDesc = currentDesc + "\n" + line;
            setAttr(currentRowPrefix + "description", currentDesc);
        }
    }

    sendChat("Classic Importer", "/w gm Completely cleaned and populated Classic sheet for: <b>" + name + "</b>!");
}

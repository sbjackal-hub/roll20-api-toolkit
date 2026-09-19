/*
 * NPC Importer — Classic (D&D 5E 2014) sheet, confirmed mapping
 * -----------------------------------------------------------------
 * Attribute names below were confirmed empirically against a real
 * character ("Test C2") on this exact game's Classic-sheet NPCs —
 * see the attribute dump that drove this rewrite. This targets the
 * standard classic/legacy 5e sheet's flat attribute schema (works
 * with createObj("attribute", ...) — no Experimental sandbox needed).
 *
 * USAGE:  !import-npc-text|Handout Name
 *
 * Handles: name, type/size/alignment line, AC, HP (+ formula), speed,
 * six ability scores, Saving Throws, Skills, Senses, Languages,
 * Challenge (+ XP if present), Traits, Actions.
 */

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

// --- Lookup tables: statblock label -> confirmed attribute stub ---

var SAVE_STUB = {
    "str": "str", "strength": "str",
    "dex": "dex", "dexterity": "dex",
    "con": "con", "constitution": "con",
    "int": "int", "intelligence": "int",
    "wis": "wis", "wisdom": "wis",
    "cha": "cha", "charisma": "cha"
};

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

function parseWorkingNPC(rawText) {
    var lines = rawText.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(function(l) { return l.length > 0; });
    if (lines.length === 0) return;

    var name = lines[0];

    var character = createObj("character", {
        name: name,
        archived: false
    });
    var charId = character.id;

    function setAttr(attrName, currentVal, maxVal) {
        if (currentVal === undefined || currentVal === null || attrName === undefined) return;
        createObj("attribute", {
            characterid: charId,
            name: attrName,
            current: currentVal.toString(),
            max: (maxVal !== undefined && maxVal !== null) ? maxVal.toString() : ""
        });
    }

    setAttr("npc", "1");

    var section = "traits";

    for (var i = 1; i < lines.length; i++) {
        var line = lines[i];

        // Type/Size/Alignment — one freeform line, written verbatim
        // (confirmed: npc_type holds whatever raw text you give it)
        if (i === 1 && /^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b/i.test(line)) {
            setAttr("npc_type", line);
            continue;
        }

        if (/^Armor Class/i.test(line)) {
            var acMatch = line.match(/Armor Class\s+(\d+)/i);
            if (acMatch) setAttr("npc_ac", acMatch[1]);
            continue;
        }

        if (/^Hit Points/i.test(line)) {
            var hpMatch = line.match(/Hit Points\s+(\d+)\s*\(([^)]+)\)/i);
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

        if (/STR/i.test(line) && /DEX/i.test(line)) {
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
            var stBody = line.replace(/^Saving Throws\s*/i, "");
            var stRegex = /([A-Za-z]+)\s*([+-]\d+)/g;
            var stMatch;
            while ((stMatch = stRegex.exec(stBody)) !== null) {
                var stub = SAVE_STUB[stMatch[1].toLowerCase()];
                if (!stub) continue;
                var bonus = stMatch[2].replace("+", "");
                setAttr("npc_" + stub + "_save", bonus);
                setAttr("npc_" + stub + "_save_flag", "1");
            }
            continue;
        }

        // Skills — e.g. "Skills Athletics +5, Intimidation +3 (+7 involving weaker targets), Perception +2 ..."
        // Parenthetical caveats (like "+7 involving weaker targets") aren't captured numerically —
        // they're situational text, not a flat bonus — but nothing is lost from the source text
        // since the full stat block should also live in the handout for reference.
        if (/^Skills/i.test(line)) {
            var skBody = line.replace(/^Skills\s*/i, "");
            var skRegex = /([A-Za-z][A-Za-z ]*?)\s*([+-]\d+)(?:\s*\([^)]*\))?/g;
            var skMatch;
            while ((skMatch = skRegex.exec(skBody)) !== null) {
                var skillName = skMatch[1].trim().toLowerCase();
                var skillStub = SKILL_STUB[skillName];
                if (!skillStub) continue;
                var skillBonus = skMatch[2].replace("+", "");
                setAttr("npc_" + skillStub, skillBonus);
                setAttr("npc_" + skillStub + "_base", skillBonus);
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

        // Challenge — e.g. "Challenge 4 (1,100 XP)"
        if (/^Challenge/i.test(line)) {
            var crMatch = line.match(/Challenge\s*([0-9\/]+)\s*(?:\(([\d,]+)\s*XP\))?/i);
            if (crMatch) {
                setAttr("npc_challenge", crMatch[1]);
                if (crMatch[2]) setAttr("npc_xp", crMatch[2].replace(/,/g, ""));
            }
            continue;
        }

        if (/^Traits$/i.test(line)) { section = "traits"; continue; }
        if (/^Actions$/i.test(line)) { section = "actions"; continue; }

        var featureMatch = line.match(/^([A-Za-z0-9\s'-]+)\.\s*(.*)/);
        if (featureMatch) {
            var fName = featureMatch[1].trim();
            var fDesc = featureMatch[2].trim();

            var rowId = "-" + Math.random().toString(36).substr(2, 9);
            var rowPrefix = (section === "actions" ? "repeating_npcaction_" : "repeating_npctrait_") + rowId + "_";

            setAttr(rowPrefix + "name", fName);
            setAttr(rowPrefix + "description", fDesc);
        }
    }

    sendChat("NPC Importer", "/w gm Rebuilt NPC sheet for: <b>" + name + "</b>!");
}

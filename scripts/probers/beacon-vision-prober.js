/*
 * Beacon Vision/Equipment Prober — finding real field names for
 * darkvision/senses and inventory/equipment on the D&D 2024 (Beacon)
 * sheet, ahead of building an automated vision/light-setup script.
 * ---------------------------------------------------------------
 * Two commands, two different techniques:
 *
 *   !dump-beacon-store|Character Name
 *     Reads the character's raw "store" attribute directly (the same
 *     attribute isBeaconCharacter() checks for) and parses it as JSON.
 *     This is the character's ENTIRE sheet as Beacon actually persists
 *     it — ground truth for what data exists and how it's shaped,
 *     independent of whatever getSheetItem/setSheetItem path names
 *     turn out to work. Writes the full pretty-printed structure to a
 *     handout (too large for a chat whisper) and whispers a summary:
 *     top-level keys, plus anything whose key name looks related to
 *     vision/light/senses or inventory/equipment.
 *
 *   !dump-beacon-detail|Character Name
 *     Second-pass tool, informed by what !dump-beacon-store found: real
 *     content (item names, feature descriptions) sits in generically-named
 *     fields like "label", not in descriptively-named keys — so this scans
 *     every STRING VALUE in the tree (not just key names) for darkvision/
 *     blindsight/truesight and torch/lantern/candle-type text, and writes
 *     the full unfiltered contents of features/character/about/background
 *     plus every entry under integrants.integrants to a handout, since
 *     those are the sections most likely to hold what we're after and the
 *     first pass only caught scattered sub-keys within them.
 *
 *   !probe-beacon-vision|Character Name
 *     Same guess-and-check technique as pc-xp-field-prober.js and
 *     npc-field-prober-v2.js, but targeting senses/vision fields and
 *     the inventory/equipment container as a WHOLE (trying to get an
 *     entire array back from one getSheetItem call, the same way
 *     "appState" and "experience" came back as single values).
 *     This checks whether the *supported* read/write path matches the
 *     raw key names the store dump reveals — the store's internal
 *     shape and the getSheetItem path syntax are not guaranteed to be
 *     the same thing, so both tools matter.
 *
 * Run both against a real Beacon PC whose sheet already has at least
 * one inventory item and, ideally, a race with darkvision entered, so
 * results can be checked against something known rather than guessed.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental.
 */

var INTERESTING_KEY_PATTERN = /vision|sight|dark|light|sense|glow|lumin/i;
var INTERESTING_INVENTORY_PATTERN = /inventory|item|equip|gear|weapon|armor|carry/i;

var VISION_CANDIDATES = {
    "Senses (whole)": ["senses", "specialSenses", "special_senses"],
    "Darkvision": ["darkvision", "senses.darkvision", "vision.darkvision", "specialSenses.darkvision"],
    "Blindsight": ["blindsight", "senses.blindsight"],
    "Truesight": ["truesight", "senses.truesight"],
    "Vision (whole)": ["vision", "sight"],
    "Passive Perception": ["passivePerception", "passive_perception", "senses.passivePerception"]
};

var INVENTORY_CANDIDATES = {
    "Inventory (whole array)": ["inventory", "inventory.items", "items"],
    "Equipment (whole array)": ["equipment", "gear"]
};

on("chat:message", function(msg) {
    if (msg.type !== "api") return;

    if (msg.content.indexOf("!dump-beacon-store") === 0) {
        handleDumpStore(msg);
        return;
    }
    if (msg.content.indexOf("!probe-beacon-vision") === 0) {
        handleProbeVision(msg);
        return;
    }
    if (msg.content.indexOf("!dump-beacon-detail") === 0) {
        handleDumpDetail(msg);
        return;
    }
});

// Shared store-reading logic used by both dump commands. Returns
// {parsed, parseNote} on success, or null after already whispering the
// GM an explanation of what went wrong (empty attribute, unparseable
// value, unexpected type, etc) — callers just need to check for null.
function readBeaconStore(character, who) {
    var charName = character.get("name");
    var storeAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "store" })[0];
    if (!storeAttr) {
        sendChat(who, "/w gm No 'store' attribute found on <b>" + charName +
            "</b> — this character may not be on the Beacon sheet at all (Classic characters don't have one).");
        return null;
    }

    var raw = storeAttr.get("current");
    if (raw === undefined || raw === null || raw === "") {
        sendChat(who, "/w gm The 'store' attribute exists on <b>" + charName + "</b> but is empty.");
        return null;
    }

    var rawType = typeof raw;
    if (rawType === "object") {
        return { parsed: raw, parseNote: " (was already an object — no parsing needed)" };
    }
    if (rawType === "string") {
        try {
            return { parsed: JSON.parse(raw), parseNote: "" };
        } catch (e1) {
            var decoded = raw
                .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
                .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
            try {
                return { parsed: JSON.parse(decoded), parseNote: " (had to reverse HTML-entity escaping to parse)" };
            } catch (e2) {
                var preview = raw.substring(0, 500)
                    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                sendChat(who, "/w gm Could not parse 'store' as JSON, even after un-escaping. " +
                    "First 500 characters of the raw value:" +
                    "<br><pre style='white-space: pre-wrap; font-size: 11px;'>" + preview + "</pre>");
                return null;
            }
        }
    }
    sendChat(who, "/w gm The 'store' attribute's value came back as type <b>" + rawType +
        "</b> rather than a string or object — raw value: <code>" + String(raw).substring(0, 300) + "</code>");
    return null;
}

function getCharacterOrWhisperError(who, charName, command) {
    if (!charName) {
        sendChat(who, "/w gm Usage: <code>!" + command + "|Exact Character Name</code>");
        return null;
    }
    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat(who, "/w gm Could not find a character named: <i>" + charName + "</i>");
        return null;
    }
    return character;
}

function handleDumpStore(msg) {
    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;
    var character = getCharacterOrWhisperError("Beacon Store", charName, "dump-beacon-store");
    if (!character) return;

    var result = readBeaconStore(character, "Beacon Store");
    if (!result) return;
    var parsed = result.parsed;
    var parseNote = result.parseNote;

    // Walk the parsed structure collecting interesting key paths, and
    // separately the full top-level key list so we can see the overall shape
    // even if nothing matches the regexes below.
    var visionHits = [];
    var inventoryHits = [];
    var topLevelKeys = Object.keys(parsed);

    function walk(node, path, depth) {
        if (depth > 6 || node === null || typeof node !== "object") return;
        var keys = Array.isArray(node) ? node.map(function(_, i) { return i; }) : Object.keys(node);
        for (var i = 0; i < keys.length; i++) {
            var key = keys[i];
            var value = node[key];
            var keyStr = key.toString();
            var fullPath = path ? (path + "." + keyStr) : keyStr;

            if (INTERESTING_KEY_PATTERN.test(keyStr) && visionHits.length < 100) {
                visionHits.push(fullPath + " = " + safeStringify(value));
            }
            if (INTERESTING_INVENTORY_PATTERN.test(keyStr) && inventoryHits.length < 100) {
                inventoryHits.push(fullPath + " = " + safeStringify(value, true));
            }
            if (typeof value === "object" && value !== null) {
                walk(value, fullPath, depth + 1);
            }
        }
    }
    walk(parsed, "", 0);

    // Full dump goes to a handout — this will typically be large.
    var pretty = JSON.stringify(parsed, null, 2)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    var handoutName = charName + " - Beacon Store Dump";
    var existing = findObjs({ _type: "handout", name: handoutName })[0];
    var handout = existing || createObj("handout", { name: handoutName });
    handout.set("notes", "<h2>" + charName + " — raw Beacon store" + parseNote + "</h2>" +
        "<pre style='white-space: pre-wrap; font-size: 11px;'>" + pretty + "</pre>");

    var report = "<b>Top-level keys (" + topLevelKeys.length + "):</b> " + topLevelKeys.join(", ") + "<br><br>";
    report += "<b>Vision/senses-looking keys:</b><br>" +
        (visionHits.length > 0 ? visionHits.join("<br>") : "none matched " + INTERESTING_KEY_PATTERN);
    report += "<br><br><b>Inventory/equipment-looking keys:</b><br>" +
        (inventoryHits.length > 0 ? inventoryHits.join("<br>") : "none matched " + INTERESTING_INVENTORY_PATTERN);
    report += "<br><br>Full structure" + parseNote + " written to handout: <b>" + handoutName + "</b> — open it from the Journal.";

    sendChat("Beacon Store", "/w gm " + report);
    log("Beacon Store dump for " + charName + ": " + topLevelKeys.length + " top-level keys, " +
        visionHits.length + " vision hits, " + inventoryHits.length + " inventory hits.");
}

// Truncates arrays/objects in the whisper preview so one huge inventory
// array doesn't blow past chat's length limit — the handout has the
// untruncated version.
function safeStringify(value, isInventory) {
    var str = JSON.stringify(value);
    var cap = isInventory ? 300 : 150;
    if (str && str.length > cap) {
        return str.substring(0, cap) + "... (truncated, see handout for full value)";
    }
    return str;
}

// Value-content patterns — unlike INTERESTING_KEY_PATTERN (which matches
// key NAMES like "equipData"), this matches the actual TEXT inside label/
// description/name-type string values, since Beacon's real content (what
// a feature or item actually IS) lives in generic-named fields, not
// descriptively-named keys.
var VISION_VALUE_PATTERN = /darkvision|blindsight|truesight|tremorsense|see in (the )?dark|dim light as if it were bright/i;
var LIGHT_ITEM_VALUE_PATTERN = /torch|lantern|candle|sunrod|light stone|everburning|bullseye|hooded lantern|light source/i;

// Sections most likely to hold racial traits/feats (features) and the
// character's summary info (race name, etc) — dumped in full, unfiltered,
// since the earlier key-name-only pass could easily have missed content
// sitting in generic fields like "label" or "description".
var FULL_DUMP_SECTIONS = ["features", "character", "about", "background"];

function handleDumpDetail(msg) {
    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;
    var character = getCharacterOrWhisperError("Beacon Detail", charName, "dump-beacon-detail");
    if (!character) return;

    var result = readBeaconStore(character, "Beacon Detail");
    if (!result) return;
    var parsed = result.parsed;
    var parseNote = result.parseNote;

    // Pass 1: scan every string VALUE anywhere in the tree for vision or
    // light-item-related text, regardless of what key it's sitting under.
    var visionValueHits = [];
    var lightItemValueHits = [];

    function scanValues(node, path, depth) {
        if (depth > 8 || node === null || node === undefined) return;
        if (typeof node === "string") {
            if (VISION_VALUE_PATTERN.test(node) && visionValueHits.length < 50) {
                visionValueHits.push(path + " = " + safeStringify(node));
            }
            if (LIGHT_ITEM_VALUE_PATTERN.test(node) && lightItemValueHits.length < 50) {
                lightItemValueHits.push(path + " = " + safeStringify(node));
            }
            return;
        }
        if (typeof node !== "object") return;
        var keys = Array.isArray(node) ? node.map(function(_, i) { return i; }) : Object.keys(node);
        for (var i = 0; i < keys.length; i++) {
            var key = keys[i];
            var fullPath = path ? (path + "." + key) : key.toString();
            scanValues(node[key], fullPath, depth + 1);
        }
    }
    scanValues(parsed, "", 0);

    // Pass 2: full, unfiltered dump of the sections most likely to hold
    // racial traits/feats and character summary info, plus every full
    // integrant object (not just the equipData/weaponData sub-keys the
    // first pass caught) — there are usually few enough of these that a
    // complete dump is readable rather than overwhelming.
    var sectionDumps = "";
    FULL_DUMP_SECTIONS.forEach(function(key) {
        if (parsed[key] !== undefined) {
            sectionDumps += "<h3>" + key + "</h3><pre style='white-space: pre-wrap; font-size: 11px;'>" +
                escapeHtml(JSON.stringify(parsed[key], null, 2)) + "</pre>";
        }
    });
    if (parsed.integrants && parsed.integrants.integrants) {
        sectionDumps += "<h3>integrants.integrants (every full object)</h3><pre style='white-space: pre-wrap; font-size: 11px;'>" +
            escapeHtml(JSON.stringify(parsed.integrants.integrants, null, 2)) + "</pre>";
    }

    var handoutName = charName + " - Beacon Detail Dump";
    var existing = findObjs({ _type: "handout", name: handoutName })[0];
    var handout = existing || createObj("handout", { name: handoutName });
    handout.set("notes", "<h2>" + charName + " — detail dump" + parseNote + "</h2>" + sectionDumps);

    var report = "<b>Text matching darkvision/blindsight/truesight anywhere in the sheet:</b><br>" +
        (visionValueHits.length > 0 ? visionValueHits.join("<br>") : "no matches") + "<br><br>";
    report += "<b>Text matching torch/lantern/candle/light-item names anywhere in the sheet:</b><br>" +
        (lightItemValueHits.length > 0 ? lightItemValueHits.join("<br>") : "no matches") + "<br><br>";
    report += "Full contents of " + FULL_DUMP_SECTIONS.join(", ") + " and every integrant written to handout: <b>" + handoutName + "</b>";

    sendChat("Beacon Detail", "/w gm " + report);
    log("Beacon Detail dump for " + charName + ": " + visionValueHits.length + " vision-value hits, " +
        lightItemValueHits.length + " light-item-value hits.");
}

function escapeHtml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function handleProbeVision(msg) {
    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;
    var character = getCharacterOrWhisperError("Beacon Vision Prober", charName, "probe-beacon-vision");
    if (!character) return;

    var charId = character.id;

    (async function() {
        var hits = [];
        var fieldsWithNoHit = [];
        var ALL_CANDIDATES = {};
        Object.assign(ALL_CANDIDATES, VISION_CANDIDATES, INVENTORY_CANDIDATES);

        for (var field in ALL_CANDIDATES) {
            var found = false;
            for (var i = 0; i < ALL_CANDIDATES[field].length; i++) {
                var path = ALL_CANDIDATES[field][i];
                try {
                    var val = await getSheetItem(charId, path);
                    if (val !== undefined && val !== null && val !== "" &&
                        !(typeof val === "object" && Object.keys(val).length === 0)) {
                        hits.push(field + ': path "' + path + '" = ' + safeStringify(val, true));
                        found = true;
                    }
                } catch (e) {
                    // expected for most guesses
                }
            }
            if (!found) fieldsWithNoHit.push(field);
        }

        var report = "";
        if (hits.length > 0) {
            report += "<b>Matched paths:</b><br>" + hits.join("<br>");
        } else {
            report += "No candidate paths returned data via getSheetItem — the store dump " +
                "(<code>!dump-beacon-store</code>) is the next place to look for real key names " +
                "to try as candidates here.";
        }
        if (fieldsWithNoHit.length > 0) {
            report += "<br><br><b>No match found for:</b> " + fieldsWithNoHit.join(", ");
        }

        sendChat("Beacon Vision Prober", "/w gm " + report);
        log("Beacon Vision Prober results for " + charName + ": " + JSON.stringify(hits));
    })();
}

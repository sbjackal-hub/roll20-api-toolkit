/*
 * NPC Field Prober v2 — round 2, targeting the fields that came back
 * empty or suspicious on the first pass: Senses, Languages, and the
 * Size/Alignment portion of the header line.
 *
 * Same usage as before:  !probe-npc2|Kikki Test
 * (Kept as a separate command so you can run both probers side by side.)
 */

var CANDIDATES = {
    // Header line likely splits into separate fields rather than one string
    "Size": ["size", "npc_size", "creature_size"],
    "Alignment": ["alignment", "npc_alignment", "creature_alignment"],

    // Senses — guessing this is several discrete numeric fields, not one string
    "Darkvision": ["darkvision", "npc_darkvision", "senses_darkvision", "vision_darkvision"],
    "Blindsight": ["blindsight", "npc_blindsight", "senses_blindsight"],
    "Tremorsense": ["tremorsense", "npc_tremorsense", "senses_tremorsense"],
    "Truesight": ["truesight", "npc_truesight", "senses_truesight"],
    "Passive Perception": ["passive_perception", "npc_passive_perception", "passive_wisdom"],
    "Senses (freeform fallback)": ["senses_other", "senses_notes", "senses_display", "other_senses"],

    // Languages — guessing this may be a structured list/checklist, not one string
    "Languages (freeform fallback)": ["languages_display", "language_notes", "other_languages", "custom_languages", "language_list", "known_languages"]
};

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!probe-npc2") !== 0) return;

    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;

    if (!charName) {
        sendChat("Prober2", "/w gm Usage: <code>!probe-npc2|Exact Character Name</code>");
        return;
    }

    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat("Prober2", "/w gm Could not find a character named: <i>" + charName + "</i>");
        return;
    }

    var charId = character.id;

    (async function() {
        var hits = [];
        var fieldsWithNoHit = [];

        for (var field in CANDIDATES) {
            var found = false;
            for (var i = 0; i < CANDIDATES[field].length; i++) {
                var path = CANDIDATES[field][i];
                try {
                    var val = await getSheetItem(charId, path);
                    if (val !== undefined && val !== null && val !== "" &&
                        !(typeof val === "object" && Object.keys(val).length === 0)) {
                        hits.push(field + ': path "' + path + '" = ' + JSON.stringify(val));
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
            report += "No candidate paths returned data.";
        }
        if (fieldsWithNoHit.length > 0) {
            report += "<br><br><b>Still no match for:</b> " + fieldsWithNoHit.join(", ");
        }

        sendChat("Prober2", "/w gm " + report);
        log("Prober2 results for " + charName + ": " + JSON.stringify(hits));
    })();
});

/*
 * NPC Field Prober — Beacon (D&D 2024 sheet) path discovery
 * ------------------------------------------------------------
 * attr-dumper.js revealed this sheet stores data in a serialized
 * "store"/"builder" blob, not individual attribute objects — so raw
 * attribute inspection can't tell us field names. Instead, this script
 * tries a list of likely getSheetItem path guesses against a character
 * you've already filled in with known values, and reports back which
 * guesses actually return real data.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental. getSheetItem/setSheetItem don't exist on Default.
 *
 * USAGE:
 *   !probe-npc|Kikki Test
 *
 * Edit the CANDIDATES map below to add more guesses if a field comes
 * back empty — for anything that doesn't resolve, try browsing the
 * Roll20 API Discord/forum for "Beacon" or "D&D 2024" field name
 * references, since there's no official published list yet.
 */

var CANDIDATES = {
    "NPC toggle": ["appState", "npc", "npc_toggle", "sheet_type"],
    "AC": ["ac", "npc_ac", "armor_class", "ac_value", "combat.ac"],
    "HP": ["hp", "npc_hpbase", "hp_current", "hit_points", "combat.hp"],
    "HP max": ["hp_max", "npc_hpbase_max", "hit_points_max"],
    "Speed": ["speed", "npc_speed", "walk_speed", "speed_walk", "speed.walk"],
    "STR": ["strength", "str", "strength_score", "npc_strength", "abilities.strength"],
    "DEX": ["dexterity", "dex", "dexterity_score", "abilities.dexterity"],
    "CON": ["constitution", "con", "constitution_score", "abilities.constitution"],
    "INT": ["intelligence", "int", "intelligence_score", "abilities.intelligence"],
    "WIS": ["wisdom", "wis", "wisdom_score", "abilities.wisdom"],
    "CHA": ["charisma", "cha", "charisma_score", "abilities.charisma"],
    "Senses": ["senses", "npc_senses"],
    "Languages": ["languages", "npc_languages"],
    "CR": ["cr", "challenge", "npc_challenge", "challenge_rating"],
    "Type/Size/Alignment": ["type", "npc_type", "creature_type", "size_type_alignment"]
};

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!probe-npc") !== 0) return;

    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;

    if (!charName) {
        sendChat("Prober", "/w gm Usage: <code>!probe-npc|Exact Character Name</code>");
        return;
    }

    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat("Prober", "/w gm Could not find a character named: <i>" + charName + "</i>");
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
                    // path doesn't exist on this sheet — expected for most guesses, ignore
                }
            }
            if (!found) fieldsWithNoHit.push(field);
        }

        var report = "";
        if (hits.length > 0) {
            report += "<b>Matched paths:</b><br>" + hits.join("<br>");
        } else {
            report += "No candidate paths returned data at all — double check the sandbox is Experimental.";
        }
        if (fieldsWithNoHit.length > 0) {
            report += "<br><br><b>No match found for:</b> " + fieldsWithNoHit.join(", ") +
                " — add more guesses to CANDIDATES and re-run.";
        }

        sendChat("Prober", "/w gm " + report);
        log("Prober results for " + charName + ": " + JSON.stringify(hits));
    })();
});

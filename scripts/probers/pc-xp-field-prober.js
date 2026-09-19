/*
 * PC XP/Level Field Prober — Beacon (D&D 2024 sheet) path discovery
 * ---------------------------------------------------------------
 * Same technique as npc-field-prober.js, but targeting a PC's
 * experience/level fields instead of NPC statblock fields. Run this
 * against the monk's character (or any Beacon PC) after making sure
 * their sheet has a known XP total entered, so guesses can be
 * confirmed against a real value.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental.
 *
 * USAGE:
 *   !probe-pc-xp|Character Name
 */

var CANDIDATES = {
    "Experience/XP": ["experience", "xp", "exp", "total_xp", "xp_total", "xp_current"],
    "Level": ["level", "character_level", "total_level", "class_level"],
    "Class": ["class", "character_class", "class_name"],
    "Next level XP threshold": ["xp_needed", "xp_next_level", "next_level_xp", "level_xp_threshold"],
    "Milestone toggle": ["milestone", "milestone_leveling", "uses_milestone"]
};

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!probe-pc-xp") !== 0) return;

    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;

    if (!charName) {
        sendChat("PC Prober", "/w gm Usage: <code>!probe-pc-xp|Exact Character Name</code>");
        return;
    }

    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat("PC Prober", "/w gm Could not find a character named: <i>" + charName + "</i>");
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
            report += "No candidate paths returned data — double check Experimental sandbox is active.";
        }
        if (fieldsWithNoHit.length > 0) {
            report += "<br><br><b>No match found for:</b> " + fieldsWithNoHit.join(", ");
        }

        sendChat("PC Prober", "/w gm " + report);
        log("PC Prober results for " + charName + ": " + JSON.stringify(hits));
    })();
});

/*
 * XP Tracker — dual-path, mixed Classic/Beacon party support
 * -----------------------------------------------------------------
 * Confirmed field mapping:
 *   Classic NPC:  npc_xp            (flat attribute)
 *   Classic PC:   experience        (flat attribute, standard 5e OGL sheet)
 *   Beacon PC:    experience        (getSheetItem/setSheetItem path)
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental (needed for the Beacon branch; harmless for Classic).
 *
 * USAGE:
 *   1. Select the token(s) of the NPCs that were defeated.
 *   2. Select the token(s) of the PCs who should receive XP
 *      (Classic and Beacon PCs can be mixed in the same selection).
 *   3. Run:  !award-xp
 *
 *   The script sums npc_xp across every selected NPC token, splits
 *   it evenly across every selected PC token, and adds that amount
 *   to each PC's current experience — auto-detecting Classic vs.
 *   Beacon per character.
 *
 *   Tip: select NPC tokens and PC tokens together in one drag-select
 *   before running the command — the script sorts them out itself
 *   by checking each character for the presence of "npc" = 1.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!award-xp") !== 0) return;

    if (!msg.selected || msg.selected.length === 0) {
        sendChat("XP Tracker", "/w gm Select the defeated NPC token(s) and the PC token(s) to award XP to, then run !award-xp.");
        return;
    }

    (async function() {
        var npcChars = [];
        var pcChars = [];

        for (var i = 0; i < msg.selected.length; i++) {
            var token = getObj("graphic", msg.selected[i]._id);
            if (!token) continue;
            var character = getObj("character", token.get("represents"));
            if (!character) continue;

            var isBeacon = isBeaconCharacter(character);
            var isNpc = await isNpcCharacter(character, isBeacon);

            if (isNpc) {
                npcChars.push({ character: character, isBeacon: isBeacon });
            } else {
                pcChars.push({ character: character, isBeacon: isBeacon });
            }
        }

        if (npcChars.length === 0) {
            sendChat("XP Tracker", "/w gm No NPC tokens found in your selection.");
            return;
        }
        if (pcChars.length === 0) {
            sendChat("XP Tracker", "/w gm No PC tokens found in your selection.");
            return;
        }

        // Sum XP across all selected NPCs (Classic-only field for now —
        // Beacon NPCs use the integrant system and aren't supported here)
        var totalXp = 0;
        var npcNames = [];
        for (var n = 0; n < npcChars.length; n++) {
            var npcEntry = npcChars[n];
            if (npcEntry.isBeacon) {
                sendChat("XP Tracker", "/w gm Skipping " + npcEntry.character.get("name") +
                    " — Beacon NPC XP isn't supported by this script yet.");
                continue;
            }
            var xpAttr = findObjs({ _type: "attribute", _characterid: npcEntry.character.id, name: "npc_xp" })[0];
            var xpVal = xpAttr ? parseInt(xpAttr.get("current"), 10) : 0;
            if (!isNaN(xpVal)) {
                totalXp += xpVal;
                npcNames.push(npcEntry.character.get("name") + " (" + xpVal + " XP)");
            }
        }

        if (totalXp === 0) {
            sendChat("XP Tracker", "/w gm Total XP came out to 0 — check that the selected NPCs have npc_xp set.");
            return;
        }

        var splitXp = Math.floor(totalXp / pcChars.length);
        var pcResults = [];

        for (var p = 0; p < pcChars.length; p++) {
            var pcEntry = pcChars[p];
            var pcName = pcEntry.character.get("name");
            var newTotal;

            if (pcEntry.isBeacon) {
                var currentXp = await getSheetItem(pcEntry.character.id, "experience");
                currentXp = parseInt(currentXp, 10) || 0;
                newTotal = currentXp + splitXp;
                await setSheetItem(pcEntry.character.id, "experience", newTotal);
            } else {
                var expAttr = findObjs({ _type: "attribute", _characterid: pcEntry.character.id, name: "experience" })[0];
                var curVal = expAttr ? (parseInt(expAttr.get("current"), 10) || 0) : 0;
                newTotal = curVal + splitXp;
                if (expAttr) {
                    expAttr.set("current", newTotal.toString());
                } else {
                    createObj("attribute", {
                        characterid: pcEntry.character.id,
                        name: "experience",
                        current: newTotal.toString()
                    });
                }
            }

            pcResults.push(pcName + ": +" + splitXp + " -> " + newTotal + " total");
        }

        sendChat("XP Tracker", "/w gm Defeated: " + npcNames.join(", ") +
            "<br>Total XP: " + totalXp + " split " + pcChars.length + " ways (" + splitXp + " each)<br>" +
            pcResults.join("<br>"));
    })();
});

// A character is "Beacon" if it has a store attribute (the serialized
// state blob) — Classic characters never have this.
function isBeaconCharacter(character) {
    var storeAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "store" })[0];
    return !!storeAttr;
}

// NPC detection: Classic uses a flat "npc" attribute (1/0). Beacon NPC
// detection isn't fully confirmed yet (see earlier probing — "appState"
// looked like a candidate) so this treats any Beacon character passed
// in as a PC by default; adjust if you confirm the real Beacon NPC flag.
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

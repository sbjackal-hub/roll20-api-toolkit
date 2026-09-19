/*
 * XP Tracker v2 — dual-path, mixed Classic/Beacon party support
 * -----------------------------------------------------------------
 * Confirmed field mapping:
 *   Classic NPC:  npc_xp            (flat attribute)
 *   Classic PC:   experience        (flat attribute, standard 5e OGL sheet)
 *   Beacon PC:    experience        (getSheetItem/setSheetItem path)
 *
 * Beacon NPC XP isn't supported — there are no Beacon NPCs in the game
 * to test against yet, so rather than guess a field name this stays
 * conservative and skips them with a warning, same as the damage
 * tracker.
 *
 * REQUIRES: Game Settings -> Mod (API) Scripts -> Sandbox Version =
 * Experimental (needed for the Beacon branch; harmless for Classic).
 *
 * COMMANDS:
 *
 *   !award-xp
 *     Select defeated NPC token(s) + PC token(s) together, then run
 *     this. Sums npc_xp across selected NPCs, SPLITS it evenly across
 *     selected PCs, and adds that share to each PC's current total.
 *
 *   !award-xp-manual|<amount>|<optional reason>
 *     Select PC token(s) only, then run this for non-combat XP
 *     (roleplay, quest completion, milestones, etc). Each selected PC
 *     gets the FULL <amount> added (not split) — this is a deliberate
 *     difference from combat XP, since story awards are usually
 *     "everyone gets X", not "share X between you".
 *     Example:  !award-xp-manual|50|clever handling of the negotiation
 *
 *   Both commands whisper a detailed breakdown to the GM and post a
 *   shorter public message to the table so players see XP land.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;

    if (msg.content.indexOf("!award-xp-manual") === 0) {
        handleManualAward(msg);
        return;
    }

    if (msg.content.indexOf("!award-xp") === 0) {
        handleCombatAward(msg);
        return;
    }
});

function handleCombatAward(msg) {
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
        var remainder = totalXp - (splitXp * pcChars.length);

        var results = await awardXpToPCs(pcChars, splitXp);

        var gmMsg = "Defeated: " + npcNames.join(", ") +
            "<br>Total XP: " + totalXp + " split " + pcChars.length + " ways (" + splitXp + " each" +
            (remainder > 0 ? ", " + remainder + " XP left over — not distributed" : "") + ")<br>" +
            results.map(function(r) { return r.name + ": +" + splitXp + " -> " + r.newTotal + " total"; }).join("<br>");
        sendChat("XP Tracker", "/w gm " + gmMsg);

        var pcNameList = results.map(function(r) { return r.name; }).join(", ");
        var publicMsg = "🎉 " + pcNameList + (results.length > 1 ? " have" : " has") +
            " gained <b>" + splitXp + " XP</b> for defeating " + npcNames.map(function(n) {
                return n.replace(/\s*\(\d+ XP\)$/, "");
            }).join(", ") + "!";
        sendChat("XP Tracker", publicMsg);
    })();
}

function handleManualAward(msg) {
    if (!msg.selected || msg.selected.length === 0) {
        sendChat("XP Tracker", "/w gm Select the PC token(s) to award XP to, then run !award-xp-manual|<amount>|<reason>.");
        return;
    }

    var args = msg.content.split("|");
    var amount = parseInt(args[1], 10);
    var reason = args[2] ? args[2].trim() : "";

    if (isNaN(amount) || amount <= 0) {
        sendChat("XP Tracker", "/w gm Usage: <code>!award-xp-manual|amount|optional reason</code> — amount must be a positive number.");
        return;
    }

    (async function() {
        var pcChars = [];

        for (var i = 0; i < msg.selected.length; i++) {
            var token = getObj("graphic", msg.selected[i]._id);
            if (!token) continue;
            var character = getObj("character", token.get("represents"));
            if (!character) continue;

            var isBeacon = isBeaconCharacter(character);
            var isNpc = await isNpcCharacter(character, isBeacon);
            if (!isNpc) {
                pcChars.push({ character: character, isBeacon: isBeacon });
            }
        }

        if (pcChars.length === 0) {
            sendChat("XP Tracker", "/w gm No PC tokens found in your selection (NPC tokens are ignored for manual awards).");
            return;
        }

        // Manual awards give the FULL amount to each selected PC, not a split.
        var results = await awardXpToPCs(pcChars, amount);

        var gmMsg = "Manual award: " + amount + " XP each" + (reason ? " (" + reason + ")" : "") + "<br>" +
            results.map(function(r) { return r.name + ": +" + amount + " -> " + r.newTotal + " total"; }).join("<br>");
        sendChat("XP Tracker", "/w gm " + gmMsg);

        var pcNameList = results.map(function(r) { return r.name; }).join(", ");
        var publicMsg = "✨ " + pcNameList + (results.length > 1 ? " have" : " has") +
            " gained <b>" + amount + " XP</b>" + (reason ? " for " + reason : "") + "!";
        sendChat("XP Tracker", publicMsg);
    })();
}

// Adds `amountEach` XP to every entry in pcEntries (auto-detecting Classic
// vs Beacon per character) and returns [{name, newTotal}, ...].
async function awardXpToPCs(pcEntries, amountEach) {
    var results = [];

    for (var p = 0; p < pcEntries.length; p++) {
        var pcEntry = pcEntries[p];
        var pcName = pcEntry.character.get("name");
        var newTotal;

        if (pcEntry.isBeacon) {
            var currentXp = await getSheetItem(pcEntry.character.id, "experience");
            currentXp = parseInt(currentXp, 10) || 0;
            newTotal = currentXp + amountEach;
            await setSheetItem(pcEntry.character.id, "experience", newTotal);
        } else {
            var expAttr = findObjs({ _type: "attribute", _characterid: pcEntry.character.id, name: "experience" })[0];
            var curVal = expAttr ? (parseInt(expAttr.get("current"), 10) || 0) : 0;
            newTotal = curVal + amountEach;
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

        results.push({ name: pcName, newTotal: newTotal });
    }

    return results;
}

// A character is "Beacon" if it has a store attribute (the serialized
// state blob) — Classic characters never have this.
function isBeaconCharacter(character) {
    var storeAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "store" })[0];
    return !!storeAttr;
}

// NPC detection: Classic uses a flat "npc" attribute (1/0). Beacon NPC
// detection isn't fully confirmed (see earlier probing — "appState"
// looked like a candidate) so this treats any Beacon character as a PC
// by default; adjust if you confirm the real Beacon NPC flag.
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

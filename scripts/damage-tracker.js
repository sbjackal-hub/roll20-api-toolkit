/*
 * Damage Tracker — Classic-sheet NPCs
 * -----------------------------------------------------------------
 * Updates the NPC's real "hp" attribute (current/max sub-values,
 * confirmed from the Test C2 / Desert Shaman attribute dumps) AND
 * appends a line to the "Scratch Paper" handout as a running log —
 * so you get both live HP tracking on the sheet and a session
 * history in one place. If current HP is blank, the NPC is treated
 * as being at full health (current == max) before applying the
 * change — matches how a freshly-imported NPC's hp field behaves.
 *
 * Beacon NPCs are NOT supported (same reason as the XP tracker —
 * HP there lives inside the integrant system, not a flat attribute,
 * and unlike XP/currency this hasn't been confirmed to behave the
 * same way — there are no Beacon NPCs in the game to test against
 * yet, so this stays conservative rather than guessing). Selected
 * Beacon NPCs are skipped with a whispered warning rather than
 * silently mishandled.
 *
 * Damage can drive HP negative (overkill tracking, no clamp).
 * Healing is capped at max HP (can't out-heal your max).
 *
 * COMMANDS:
 *
 *   !damage|<amount>|<optional source>
 *     Select NPC token(s), subtracts <amount> from each one's
 *     current HP. Example:  !damage|15|fire breath
 *
 *   !heal|<amount>|<optional source>
 *     Select NPC token(s), adds <amount> to each one's current HP,
 *     capped at max. Example:  !heal|10|cleric's channel divinity
 *
 *   !hp-set|<value>
 *     Select NPC token(s), directly sets current HP to <value> —
 *     for corrections, no public message, GM-only.
 *
 *   Both !damage and !heal whisper a detailed breakdown to the GM
 *   (including new current/max) and post a public message to the
 *   table announcing only the amount and source — no remaining HP.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;

    if (msg.content.indexOf("!hp-set") === 0) {
        handleHpSet(msg);
        return;
    }
    if (msg.content.indexOf("!damage") === 0) {
        handleHpChange(msg, "damage");
        return;
    }
    if (msg.content.indexOf("!heal") === 0) {
        handleHpChange(msg, "heal");
        return;
    }
});

function handleHpChange(msg, mode) {
    if (!msg.selected || msg.selected.length === 0) {
        sendChat("Damage Tracker", "/w gm Select the NPC token(s) first, then run !" + mode + "|amount|optional source.");
        return;
    }

    var args = msg.content.split("|");
    var amount = parseInt(args[1], 10);
    var source = args[2] ? args[2].trim() : "";

    if (isNaN(amount) || amount <= 0) {
        sendChat("Damage Tracker", "/w gm Usage: <code>!" + mode + "|amount|optional source</code> — amount must be a positive number.");
        return;
    }

    var delta = (mode === "damage") ? -amount : amount;

    var results = [];
    var skippedBeacon = [];

    for (var i = 0; i < msg.selected.length; i++) {
        var token = getObj("graphic", msg.selected[i]._id);
        if (!token) continue;
        var character = getObj("character", token.get("represents"));
        if (!character) continue;

        if (isBeaconCharacter(character)) {
            skippedBeacon.push(character.get("name"));
            continue;
        }

        var hpAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "hp" })[0];
        var maxHp = hpAttr ? parseInt(hpAttr.get("max"), 10) : NaN;
        var curHp = hpAttr ? parseInt(hpAttr.get("current"), 10) : NaN;

        // Blank/missing current HP means "at full" — fall back to max
        if (isNaN(curHp)) curHp = isNaN(maxHp) ? 0 : maxHp;

        var newHp = curHp + delta;

        // Damage can go negative (overkill); healing caps at max (if known)
        if (mode === "heal" && !isNaN(maxHp)) {
            newHp = Math.min(newHp, maxHp);
        }

        if (hpAttr) {
            hpAttr.set("current", newHp.toString());
        } else {
            createObj("attribute", {
                characterid: character.id,
                name: "hp",
                current: newHp.toString(),
                max: isNaN(maxHp) ? "" : maxHp.toString()
            });
        }

        results.push({
            name: character.get("name"),
            before: curHp,
            after: newHp,
            max: isNaN(maxHp) ? "?" : maxHp
        });
    }

    if (results.length === 0) {
        sendChat("Damage Tracker", "/w gm No Classic-sheet NPC tokens found in your selection." +
            (skippedBeacon.length > 0 ? " (Skipped Beacon NPC(s): " + skippedBeacon.join(", ") + " — not supported yet.)" : ""));
        return;
    }

    var verb = (mode === "damage") ? "takes" : "heals for";
    var gmLines = results.map(function(r) {
        return r.name + ": " + r.before + " -> " + r.after + " / " + r.max + " HP";
    });
    var gmMsg = (mode === "damage" ? "Damage" : "Healing") + ": " + amount + (source ? " (" + source + ")" : "") + "<br>" +
        gmLines.join("<br>");
    if (skippedBeacon.length > 0) {
        gmMsg += "<br>Skipped Beacon NPC(s): " + skippedBeacon.join(", ") + " — not supported yet.";
    }
    sendChat("Damage Tracker", "/w gm " + gmMsg);

    var nameList = results.map(function(r) { return r.name; }).join(", ");
    var emoji = (mode === "damage") ? "💥" : "💚";
    var publicMsg = emoji + " " + nameList + " " + verb + " " + amount +
        (source ? " " + source : "") + "!";
    sendChat("Damage Tracker", publicMsg);

    var logLine = (mode === "damage" ? "Damage" : "Healing") + " " + amount +
        (source ? " (" + source + ")" : "") + " — " +
        results.map(function(r) { return r.name + " " + r.before + "->" + r.after + "/" + r.max; }).join(", ");
    appendToScratchPaper(logLine);
}

function handleHpSet(msg) {
    if (!msg.selected || msg.selected.length === 0) {
        sendChat("Damage Tracker", "/w gm Select the NPC token(s) first, then run !hp-set|value.");
        return;
    }

    var args = msg.content.split("|");
    var value = parseInt(args[1], 10);

    if (isNaN(value)) {
        sendChat("Damage Tracker", "/w gm Usage: <code>!hp-set|value</code> — value must be a number.");
        return;
    }

    var results = [];
    var skippedBeacon = [];

    for (var i = 0; i < msg.selected.length; i++) {
        var token = getObj("graphic", msg.selected[i]._id);
        if (!token) continue;
        var character = getObj("character", token.get("represents"));
        if (!character) continue;

        if (isBeaconCharacter(character)) {
            skippedBeacon.push(character.get("name"));
            continue;
        }

        var hpAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "hp" })[0];
        if (hpAttr) {
            hpAttr.set("current", value.toString());
        } else {
            createObj("attribute", { characterid: character.id, name: "hp", current: value.toString(), max: "" });
        }

        results.push(character.get("name") + ": set to " + value);
    }

    if (results.length === 0) {
        sendChat("Damage Tracker", "/w gm No Classic-sheet NPC tokens found in your selection.");
        return;
    }

    var gmMsg = "HP override:<br>" + results.join("<br>");
    if (skippedBeacon.length > 0) {
        gmMsg += "<br>Skipped Beacon NPC(s): " + skippedBeacon.join(", ") + " — not supported yet.";
    }
    sendChat("Damage Tracker", "/w gm " + gmMsg);

    appendToScratchPaper("HP override: " + results.join(", "));
}

// Appends one line to the "Scratch Paper" handout, creating it if it
// doesn't exist yet. Handout notes are fetched async, so this can't
// return a value synchronously — callers just fire it and move on.
function appendToScratchPaper(line) {
    var handout = findObjs({ _type: "handout", name: "Scratch Paper" })[0];
    if (!handout) {
        handout = createObj("handout", { name: "Scratch Paper" });
    }

    var timestamp = "";
    try {
        timestamp = "[" + new Date().toLocaleTimeString("en-US", { timeZone: "America/Chicago" }) + "] ";
    } catch (e) {
        // Date formatting isn't guaranteed in every sandbox environment —
        // fall back to no timestamp rather than failing the log entirely.
    }

    handout.get("notes", function(notes) {
        var existing = notes || "";
        var updated = existing + (existing ? "<br>" : "") + timestamp + line;
        handout.set("notes", updated);
    });
}

// A character is "Beacon" if it has a store attribute (the serialized
// state blob) — Classic characters never have this.
function isBeaconCharacter(character) {
    var storeAttr = findObjs({ _type: "attribute", _characterid: character.id, name: "store" })[0];
    return !!storeAttr;
}

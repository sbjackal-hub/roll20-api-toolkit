/*
 * Attribute Dumper — diagnostic tool for the D&D 2024 (Beacon) sheet
 * ---------------------------------------------------------------
 * There's no published source for the new "D&D Fifth Edition (5E & 5.5E)"
 * sheet, so the fastest reliable way to learn its real field names is to
 * fill out one NPC by hand in the sheet UI, then dump every attribute
 * object that got created for that character.
 *
 * USAGE:
 *   1. Manually create an NPC on the new sheet. Fill in AC, HP, all six
 *      ability scores, Senses, Languages, Challenge Rating, one Trait
 *      row, and one Action row — use distinctive values (e.g. AC 37,
 *      HP 999) so they're easy to spot in the dump.
 *   2. In chat, run:  !dump-npc-attrs|Exact Character Name
 *   3. Read the whisper — each line is "attributeName = currentValue"
 *      (plus max, if the attribute has one). Those names are the real
 *      paths to use with setSheetItem/getSheetItem.
 *
 * Note: this reads the underlying Attribute objects directly via
 * findObjs, which works on both the Default and Experimental sandbox.
 * It's read-only, so it's safe to leave installed alongside your real
 * importer script while you're reverse-engineering field names.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!dump-npc-attrs") !== 0) return;

    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;

    if (!charName) {
        sendChat("Attr Dumper", "/w gm Usage: <code>!dump-npc-attrs|Exact Character Name</code>");
        return;
    }

    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat("Attr Dumper", "/w gm Could not find a character named: <i>" + charName + "</i>");
        return;
    }

    var attrs = findObjs({ _type: "attribute", characterid: character.id });

    if (attrs.length === 0) {
        sendChat("Attr Dumper", "/w gm No attribute objects found on that character. " +
            "On the 2024 sheet, some fields may not create an Attribute object until " +
            "they're edited — make sure you actually typed values into each field " +
            "(not just left defaults), then try again.");
        return;
    }

    var lines = attrs.map(function(a) {
        var name = a.get("name");
        var current = a.get("current");
        var max = a.get("max");
        return name + " = " + current + (max ? (" | max: " + max) : "");
    });

    lines.sort();

    // Chat whispers have a length limit that large attribute lists blow
    // straight through, so write the full list to a handout instead.
    var escaped = lines.map(function(l) {
        return l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    });

    var handoutName = charName + " - Attribute Dump";
    var existing = findObjs({ _type: "handout", name: handoutName })[0];
    var handout = existing || createObj("handout", { name: handoutName });

    handout.set("notes", "<h2>" + charName + " — " + lines.length + " attributes</h2><pre style='white-space: pre-wrap; font-size: 12px;'>" + escaped.join("\n") + "</pre>");

    sendChat("Attr Dumper", "/w gm Found " + lines.length + " attribute(s) on <b>" + charName +
        "</b>. Wrote the full list to a handout named: <b>" + handoutName + "</b> — open it from the Journal.");

    log("Attr Dumper: dumped " + lines.length + " attributes for character " + character.id);
});

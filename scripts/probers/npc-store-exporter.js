/*
 * NPC Store Exporter — dumps the raw serialized state blob
 * -----------------------------------------------------------
 * attr-dumper.js showed that Beacon characters store their data as
 * one big JSON blob in "store" and "builder" attributes, rather than
 * individual fields. Guessing getSheetItem path names one at a time
 * is slow — this script pulls those blobs directly and writes them,
 * pretty-printed, into a handout so you can Ctrl+F for known values
 * (like "60" for darkvision, or "Gnollish") to find the real key
 * names around them.
 *
 * USAGE:
 *   !export-npc-store|Kikki Test
 *
 * Then open the handout named "<CharName> - Store Dump" from the
 * Journal and read its GM notes.
 *
 * Note: this reads the classic attribute object directly (works on
 * Default or Experimental sandbox), it does NOT use getSheetItem.
 */

on("chat:message", function(msg) {
    if (msg.type !== "api") return;
    if (msg.content.indexOf("!export-npc-store") !== 0) return;

    var args = msg.content.split("|");
    var charName = args[1] ? args[1].trim() : null;

    if (!charName) {
        sendChat("Store Exporter", "/w gm Usage: <code>!export-npc-store|Exact Character Name</code>");
        return;
    }

    var character = findObjs({ _type: "character", name: charName })[0];
    if (!character) {
        sendChat("Store Exporter", "/w gm Could not find a character named: <i>" + charName + "</i>");
        return;
    }

    var storeAttr = findObjs({ _type: "attribute", characterid: character.id, name: "store" })[0];
    var builderAttr = findObjs({ _type: "attribute", characterid: character.id, name: "builder" })[0];

    var output = "<h2>" + charName + " — Store Dump</h2>";

    [["store", storeAttr], ["builder", builderAttr]].forEach(function(pair) {
        var label = pair[0];
        var attr = pair[1];
        output += "<h3>" + label + "</h3>";

        if (!attr) {
            output += "<p>(no " + label + " attribute found)</p>";
            return;
        }

        var raw = attr.get("current");
        var pretty;

        if (typeof raw === "object" && raw !== null) {
            // .get("current") already gave us a real object, not a JSON string
            try {
                pretty = JSON.stringify(raw, null, 2);
            } catch (e) {
                pretty = "(object present but could not be stringified: " + e.message + ")";
            }
        } else if (typeof raw === "string") {
            try {
                var parsed = JSON.parse(raw);
                pretty = JSON.stringify(parsed, null, 2);
            } catch (e) {
                pretty = "(string value, not valid JSON — showing raw)\n" + raw;
            }
        } else {
            pretty = "(unexpected type: " + typeof raw + ")\n" + String(raw);
        }

        // Handouts render notes as HTML, so wrap in <pre> and escape it,
        // and chunk it because extremely long single lines can choke rendering.
        var escaped = pretty
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");

        output += "<pre style='white-space: pre-wrap; font-size: 11px;'>" + escaped + "</pre>";
    });

    var handoutName = charName + " - Store Dump";
    var existing = findObjs({ _type: "handout", name: handoutName })[0];
    var handout = existing || createObj("handout", { name: handoutName });

    handout.set("notes", output);

    sendChat("Store Exporter", "/w gm Wrote the store dump to a handout named: <b>" + handoutName +
        "</b>. Open it from the Journal and search for known values (e.g. \"60\" for darkvision, " +
        "\"Gnollish\" for languages) to find the real key names around them.");
});

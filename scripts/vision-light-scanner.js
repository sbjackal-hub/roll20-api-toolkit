/*
 * Vision & Light Scanner — reads a character's sheet (Classic or Beacon)
 * for anything that grants special vision (Darkvision, Blindsight, etc.)
 * or emits light (torches, lanterns, candles...), and helps apply the
 * matching Dynamic Lighting settings to a token — with every equipment-
 * or spell-based light source left as an explicit, easy on/off toggle
 * rather than being baked in permanently.
 *
 * Confirmed against real data from three characters this session:
 *   - Laughing Dove (Beacon/D&D 2024 sheet): integrants.integrants holds
 *     Sense-type entries (name + valueFormula.flatValue, summed across
 *     "Set Base"/"Modify" rows) and Item-type entries (name/quantity/
 *     equipData.equipped).
 *   - Euphemia Avonlea (Classic sheet, no innate darkvision): confirmed
 *     there is NO dedicated darkvision/senses attribute on this sheet at
 *     all — nothing to find is nothing to find, not a probe miss.
 *   - Shuve (Classic sheet, Tiefling): confirmed the real shape when a
 *     vision trait DOES exist —
 *       repeating_traits_<rowid>_name        = Darkvision
 *       repeating_traits_<rowid>_description = "...within 60 feet..."
 *       repeating_traits_<rowid>_source      = Racial
 *       repeating_traits_<rowid>_source_type = Tiefling
 *     i.e. plain prose, not a numeric field — the distance has to be
 *     read out of the description text.
 *
 * COMMANDS:
 *   !scan-vision|Character Name
 *       Read-only. Whispers every vision-granting trait/sense and every
 *       light-emitting item it can find, with a ready-to-edit suggested
 *       !set-light line at the bottom. Changes nothing.
 *
 *   !get-token-light|Token Name
 *   !get-token-light|selected
 *       Read-only. Dumps a token's current Dynamic Lighting / vision
 *       graphic properties, so you can sanity-check the real field
 *       values on your Roll20 version before trusting !set-light.
 *       Use "selected" (or leave the token name blank) to target
 *       whatever token(s) you currently have selected on the tabletop.
 *
 *   !set-light|Token Name|key=value|key=value|...
 *   !set-light|selected|key=value|...
 *       Applies settings to a token's graphic properties. Every key is
 *       independent and optional — set only what you want to change:
 *         sight=on|off      -> "Has Sight" (has_bright_light_vision).
 *                              Required for the token to use Dynamic
 *                              Lighting at all.
 *         dark=<feet>|off   -> innate darkvision (has_night_vision +
 *                              night_vision_distance). This is the
 *                              character's own always-on sense.
 *         bright=<feet>|off -> the token EMITS bright light out to this
 *                              radius (emits_bright_light +
 *                              bright_light_distance). Use this for a
 *                              lit torch/lantern; set bright=off the
 *                              moment it's put out or stowed.
 *         dim=<feet>|off    -> additional dim light beyond the bright
 *                              radius (emits_low_light +
 *                              low_light_distance) — the "and dim light
 *                              for an additional N feet" part of most
 *                              light sources.
 *         effect=<name>|off -> night_vision_effect. Confirmed live on
 *                              this game that "Nocturnal" is a real
 *                              accepted value (read off a token that
 *                              already had it set) — typed input here
 *                              gets Title-Cased automatically, so
 *                              effect=nocturnal sends "Nocturnal". If
 *                              your dropdown has a different second
 *                              option, check its exact spelling with
 *                              !get-token-light after setting it once
 *                              by hand, same evidence-first approach as
 *                              everything else here.
 *       A key left BLANK (e.g. "dark=" with nothing after the =) is
 *       treated as "don't touch this one" rather than an error — that's
 *       specifically so a macro built from ?{} prompts can be run with
 *       some fields left empty without accidentally forcing them on.
 *       After applying, the script reads the properties back off the
 *       token and whispers what's actually set now — never just "no
 *       error", per the lesson learned earlier this project.
 *
 * MAKING THESE INTO MACROS:
 *   Same rule as every other macro in this project — the command and
 *   every ?{} fill-in prompt must stay on ONE unbroken line with no
 *   line breaks in between, or Roll20 sends them as separate chat
 *   messages instead of resolving the dialog. Do not copy these out of
 *   a markdown table if you're ever reading them from a document —
 *   copy them only from a standalone code block, since table cells can
 *   silently mangle the pipe characters these commands depend on.
 *   Ready-to-paste versions of all three macros are provided separately
 *   as plain code blocks, not in a table, for exactly that reason.
 *
 * Safe to install alongside attr-dumper.js and beacon-vision-prober.js —
 * everything here is wrapped in its own scope so it can't collide with
 * globals from those scripts.
 */

(function () {
    "use strict";

    var VISION_NAME_PATTERN = /dark\s*vision|blind\s*sight|true\s*sight|tremor\s*sense|devil'?s?\s*sight/i;
    var VISION_TEXT_PATTERN = /see[s]? in (the )?dark|dim light as (if )?(it were |it was )?bright light|superior vision in dark/i;
    var LIGHT_ITEM_NAME_PATTERN = /torch|lantern|candle|lamp|sunrod|light[- ]?stone|everburning|glowstone|luminous/i;
    var LIGHT_ITEM_TEXT_PATTERN = /sheds (bright|dim) light|casts (bright|dim) light|bright light in a|light in a\s*\d+[- ]?f(?:oo)?t/i;

    var TOKEN_LIGHT_PROPS = [
        "name",
        "has_bright_light_vision",
        "has_night_vision",
        "night_vision_distance",
        "night_vision_effect",
        "light_sensitivity_multiplier",
        "emits_bright_light",
        "bright_light_distance",
        "emits_low_light",
        "low_light_distance",
        "light_radius",
        "light_dimradius",
        "light_hassight",
        "light_angle"
    ];

    function esc(s) {
        return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    function whisper(msg) {
        sendChat("Vision Scanner", "/w gm " + msg);
    }

    function extractFeet(text) {
        if (!text) return null;
        var m = String(text).match(/(\d+)[\s-]*f(?:ee|oo)?t/i);
        return m ? parseInt(m[1], 10) : null;
    }

    function extractLightRadii(text) {
        var result = { bright: null, dim: null };
        if (!text) return result;
        var t = String(text);
        var brightMatch = t.match(/bright light[^.]{0,40}?(\d+)[\s-]*f(?:ee|oo)?t/i);
        if (brightMatch) result.bright = parseInt(brightMatch[1], 10);
        var dimMatch = t.match(/(?:additional|dim light for an additional|dim light in a)[^.]{0,40}?(\d+)[\s-]*f(?:ee|oo)?t/i);
        if (dimMatch) result.dim = parseInt(dimMatch[1], 10);
        if (result.bright === null && result.dim === null) {
            var any = extractFeet(t);
            if (any !== null) result.bright = any;
        }
        return result;
    }

    function findCharacter(charName) {
        return findObjs({ _type: "character", name: charName })[0];
    }

    // ---- Beacon (D&D 2024) sheet reading ----

    function getBeaconStoreParsed(character) {
        var storeAttr = findObjs({ _type: "attribute", characterid: character.id, name: "store" })[0];
        if (!storeAttr) return null;
        var raw = storeAttr.get("current");
        if (raw && typeof raw === "object") return raw;
        if (typeof raw === "string") {
            try {
                return JSON.parse(raw);
            } catch (e1) {
                try {
                    var decoded = raw
                        .replace(/&quot;/g, '"')
                        .replace(/&#39;/g, "'")
                        .replace(/&lt;/g, "<")
                        .replace(/&gt;/g, ">")
                        .replace(/&amp;/g, "&");
                    return JSON.parse(decoded);
                } catch (e2) {
                    return null;
                }
            }
        }
        return null;
    }

    function scanBeacon(character) {
        var report = { sheetType: "Beacon (D&D 2024)", senses: [], items: [], notes: [] };
        var parsed = getBeaconStoreParsed(character);
        if (!parsed || !parsed.integrants || !parsed.integrants.integrants) {
            report.notes.push("Found a Beacon 'store' attribute but couldn't read integrant data out of it — the sheet's internal format may have changed. Try !dump-beacon-store on this character to look at it directly.");
            return report;
        }

        var integrants = parsed.integrants.integrants;
        var senseTotals = {}; // name -> {sum, sources: []}
        var id;

        for (id in integrants) {
            if (!integrants.hasOwnProperty(id)) continue;
            var integrant = integrants[id];
            if (!integrant || typeof integrant !== "object") continue;

            if (integrant.type === "Sense") {
                var name = integrant.name || "(unnamed sense)";
                var flat = (integrant.valueFormula && typeof integrant.valueFormula.flatValue === "number")
                    ? integrant.valueFormula.flatValue : 0;
                if (!senseTotals[name]) senseTotals[name] = { sum: 0, sources: [] };
                senseTotals[name].sum += flat;
                if (integrant.source) senseTotals[name].sources.push(integrant.source + ":" + flat);
                else senseTotals[name].sources.push(String(flat));
            }

            if (integrant.type === "Item") {
                var itemName = integrant.name || "";
                var descText = integrant.description || integrant.notes || integrant.itemDescription || integrant.text || "";
                var nameHit = LIGHT_ITEM_NAME_PATTERN.test(itemName);
                var textHit = LIGHT_ITEM_TEXT_PATTERN.test(descText);
                if (nameHit || textHit) {
                    var equipped = !!(integrant.equipData && integrant.equipData.equipped);
                    var radii = extractLightRadii(descText);
                    report.items.push({
                        name: itemName || "(unnamed item)",
                        equipped: equipped,
                        bright: radii.bright,
                        dim: radii.dim,
                        matchedVia: nameHit ? "name" : "description text",
                        rawText: descText
                    });
                }
            }
        }

        for (var senseName in senseTotals) {
            if (!senseTotals.hasOwnProperty(senseName)) continue;
            report.senses.push({
                name: senseName,
                feet: senseTotals[senseName].sum,
                detail: senseTotals[senseName].sources.join(", ")
            });
        }

        return report;
    }

    // ---- Classic sheet reading ----

    function parseRepeatingSuffix(attrName, prefix, suffixes) {
        if (attrName.indexOf(prefix) !== 0) return null;
        var rest = attrName.slice(prefix.length);
        for (var i = 0; i < suffixes.length; i++) {
            var suf = "_" + suffixes[i];
            if (rest.length > suf.length && rest.slice(-suf.length) === suf) {
                return { rowid: rest.slice(0, rest.length - suf.length), field: suffixes[i] };
            }
        }
        return null;
    }

    function scanClassic(character) {
        var report = { sheetType: "Classic", senses: [], items: [], notes: [] };
        var attrs = findObjs({ _type: "attribute", characterid: character.id });

        var traits = {}; // rowid -> {name, description, source, source_type}
        var items = {}; // rowid -> {itemname, itemcontent}

        var traitSuffixes = ["source_type", "description", "display_flag", "options-flag", "source", "name"];
        var itemSuffixes = ["itemname", "itemcontent", "itemproperties", "itemmodifiers", "itemcount", "itemweight",
            "inventorysubflag", "useasresource", "hasattack", "itemattackid", "itemresourceid", "options-flag"];

        attrs.forEach(function (a) {
            var n = a.get("name");
            var v = a.get("current");

            var t = parseRepeatingSuffix(n, "repeating_traits_", traitSuffixes);
            if (t) {
                if (!traits[t.rowid]) traits[t.rowid] = {};
                traits[t.rowid][t.field] = v;
                return;
            }

            var it = parseRepeatingSuffix(n, "repeating_inventory_", itemSuffixes);
            if (it) {
                if (!items[it.rowid]) items[it.rowid] = {};
                items[it.rowid][it.field] = v;
                return;
            }
        });

        var rowid;
        for (rowid in traits) {
            if (!traits.hasOwnProperty(rowid)) continue;
            var trait = traits[rowid];
            var name = trait.name || "";
            var desc = trait.description || "";
            var nameHit = VISION_NAME_PATTERN.test(name);
            var textHit = VISION_TEXT_PATTERN.test(desc);
            if (nameHit || textHit) {
                report.senses.push({
                    name: name || "(unnamed trait)",
                    feet: extractFeet(desc),
                    detail: (trait.source_type ? trait.source_type : (trait.source || "unknown source")) +
                        (nameHit ? "" : " — matched via description text, verify name"),
                    rawText: desc
                });
            }
        }

        for (rowid in items) {
            if (!items.hasOwnProperty(rowid)) continue;
            var item = items[rowid];
            var itemName = item.itemname || "";
            var content = item.itemcontent || "";
            var nameHit2 = LIGHT_ITEM_NAME_PATTERN.test(itemName);
            var textHit2 = LIGHT_ITEM_TEXT_PATTERN.test(content);
            if (nameHit2 || textHit2) {
                var radii = extractLightRadii(content);
                report.items.push({
                    name: itemName || "(unnamed item)",
                    equipped: null, // Classic inventory rows don't track an equipped/lit state
                    bright: radii.bright,
                    dim: radii.dim,
                    matchedVia: nameHit2 ? "name" : "item text",
                    rawText: content
                });
            }
        }

        if (Object.keys(traits).length === 0 && Object.keys(items).length === 0) {
            report.notes.push("No repeating Traits or Inventory rows found at all on this character — double check the name, or that anything's actually been entered on those tabs.");
        }

        return report;
    }

    function isBeaconCharacter(character) {
        return !!findObjs({ _type: "attribute", characterid: character.id, name: "store" })[0];
    }

    function buildSuggestedSetLight(tokenNamePlaceholder, report) {
        var parts = ["!set-light", tokenNamePlaceholder, "sight=on"];
        var darkHit = report.senses.filter(function (s) { return /dark\s*vision/i.test(s.name); })[0];
        if (darkHit && darkHit.feet) {
            parts.push("dark=" + darkHit.feet);
        } else if (report.senses.length > 0 && report.senses[0].feet) {
            parts.push("dark=" + report.senses[0].feet + " (verify this is the right sense)");
        }
        var litItem = report.items.filter(function (i) { return i.equipped !== false; })[0];
        if (litItem) {
            if (litItem.bright) parts.push("bright=" + litItem.bright);
            if (litItem.dim) parts.push("dim=" + litItem.dim);
        }
        return parts.join("|");
    }

    function formatReport(charName, report) {
        var lines = [];
        lines.push("<b>Vision/Light scan — " + esc(charName) + "</b> (" + esc(report.sheetType) + " sheet)");

        if (report.notes.length > 0) {
            lines.push("<i>" + report.notes.map(esc).join("<br>") + "</i>");
        }

        lines.push("<br><b>Innate senses found:</b>");
        if (report.senses.length === 0) {
            lines.push("None found. No darkvision/blindsight/truesight/tremorsense trait or sense entry was detected on this sheet.");
        } else {
            report.senses.forEach(function (s) {
                lines.push("&bull; " + esc(s.name) + (s.feet ? " — " + s.feet + " ft" : " — distance not detected, check manually") +
                    " (" + esc(s.detail) + ")");
            });
        }

        lines.push("<br><b>Light-emitting items found:</b>");
        if (report.items.length === 0) {
            lines.push("None found. No inventory item matched common light-source names or text (torch, lantern, candle, etc.).");
        } else {
            report.items.forEach(function (i) {
                var equipStr = i.equipped === true ? "[equipped]" : (i.equipped === false ? "[not equipped]" : "[equip state not tracked on this sheet — verify manually]");
                lines.push("&bull; " + esc(i.name) + " " + equipStr +
                    (i.bright ? " — bright " + i.bright + "ft" : "") +
                    (i.dim ? " + dim " + i.dim + "ft" : "") +
                    (!i.bright && !i.dim ? " — radius not detected, check manually" : "") +
                    " (matched via " + esc(i.matchedVia) + ")");
            });
        }

        lines.push("<br><b>Suggested command</b> (edit the token name, review the numbers, then run it):<br>" +
            "<code>" + esc(buildSuggestedSetLight("<Token Name>", report)) + "</code>");
        lines.push("Remember: equipment/spell light sources are meant to be toggled — run bright=off|dim=off the moment it's extinguished or stowed, and set them again when it's relit.");

        return lines.join("<br>");
    }

    on("chat:message", function (msg) {
        if (msg.type !== "api") return;

        // ---- !scan-vision|Character Name ----
        if (msg.content.indexOf("!scan-vision") === 0) {
            var args = msg.content.split("|");
            var charName = args[1] ? args[1].trim() : null;
            if (!charName) {
                whisper("Usage: <code>!scan-vision|Exact Character Name</code>");
                return;
            }
            var character = findCharacter(charName);
            if (!character) {
                whisper("Could not find a character named: <i>" + esc(charName) + "</i>");
                return;
            }
            var report = isBeaconCharacter(character) ? scanBeacon(character) : scanClassic(character);
            whisper(formatReport(charName, report));
            return;
        }

        // ---- !get-token-light|Token Name ----
        if (msg.content.indexOf("!get-token-light") === 0) {
            var glArgs = msg.content.split("|");
            var tokenArg = glArgs[1] ? glArgs[1].trim() : "";
            var tokens = resolveTokens(tokenArg, msg);
            if (tokens.length === 0) {
                whisper("Couldn't find that token. Give an exact token name, or select the token(s) on the tabletop and use <code>!get-token-light|selected</code>.");
                return;
            }
            tokens.forEach(function (tok) {
                var lines = ["<b>" + esc(tok.get("name") || "(unnamed token)") + "</b> (id: " + tok.id + ")"];
                TOKEN_LIGHT_PROPS.forEach(function (p) {
                    if (p === "name") return;
                    lines.push(p + " = " + tok.get(p));
                });
                whisper(lines.join("<br>"));
            });
            return;
        }

        // ---- !set-light|Token Name|key=value|... ----
        if (msg.content.indexOf("!set-light") === 0) {
            var slArgs = msg.content.split("|");
            var slTokenArg = slArgs[1] ? slArgs[1].trim() : "";
            var kvArgs = slArgs.slice(2);

            if (kvArgs.length === 0) {
                whisper("Usage: <code>!set-light|Token Name|sight=on|dark=60|bright=30|dim=30|effect=nocturnal</code> (any key optional; use 'off' to clear one, or leave a key blank to skip it). Use <code>selected</code> as the token name to target your current selection.");
                return;
            }

            var kv = {};
            kvArgs.forEach(function (pair) {
                var eq = pair.indexOf("=");
                if (eq === -1) return;
                var key = pair.slice(0, eq).trim().toLowerCase();
                var val = pair.slice(eq + 1).trim().toLowerCase();
                if (val === "") return; // left blank (e.g. by an unfilled macro prompt) -> don't touch this property
                kv[key] = val;
            });

            var setTokens = resolveTokens(slTokenArg, msg);
            if (setTokens.length === 0) {
                whisper("Couldn't find that token. Give an exact token name, or select the token(s) on the tabletop and use <code>!set-light|selected|...</code>.");
                return;
            }

            setTokens.forEach(function (tok) {
                var changes = {};
                var summary = [];

                if (kv.sight !== undefined) {
                    if (kv.sight === "off") { changes.has_bright_light_vision = false; summary.push("Has Sight: off"); }
                    else { changes.has_bright_light_vision = true; summary.push("Has Sight: on"); }
                }
                if (kv.dark !== undefined) {
                    if (kv.dark === "off") { changes.has_night_vision = false; changes.night_vision_distance = 0; summary.push("Darkvision: off"); }
                    else { var d = parseInt(kv.dark, 10); if (!isNaN(d)) { changes.has_night_vision = true; changes.night_vision_distance = d; summary.push("Darkvision: " + d + "ft"); } }
                }
                if (kv.bright !== undefined) {
                    if (kv.bright === "off") { changes.emits_bright_light = false; summary.push("Emits bright light: off"); }
                    else { var b = parseInt(kv.bright, 10); if (!isNaN(b)) { changes.emits_bright_light = true; changes.bright_light_distance = b; summary.push("Emits bright light: " + b + "ft"); } }
                }
                if (kv.dim !== undefined) {
                    if (kv.dim === "off") { changes.emits_low_light = false; summary.push("Emits dim light: off"); }
                    else { var dm = parseInt(kv.dim, 10); if (!isNaN(dm)) { changes.emits_low_light = true; changes.low_light_distance = dm; summary.push("Emits dim light (extra): " + dm + "ft"); } }
                }
                if (kv.effect !== undefined) {
                    if (kv.effect === "off" || kv.effect === "clear" || kv.effect === "none") {
                        changes.night_vision_effect = "";
                        summary.push("Night vision effect: cleared");
                    } else {
                        var effectValue = kv.effect.charAt(0).toUpperCase() + kv.effect.slice(1);
                        changes.night_vision_effect = effectValue;
                        summary.push("Night vision effect: " + effectValue);
                    }
                }

                if (Object.keys(changes).length === 0) {
                    whisper("No recognized keys in that command for token " + esc(tok.get("name") || tok.id) + ". Recognized keys: sight, dark, bright, dim.");
                    return;
                }

                tok.set(changes);

                var verifyLines = [];
                for (var key in changes) {
                    if (changes.hasOwnProperty(key)) verifyLines.push(key + " = " + tok.get(key));
                }

                whisper("<b>" + esc(tok.get("name") || "(unnamed token)") + "</b> — requested: " + summary.join(", ") +
                    "<br>Read back from the token after setting:<br>" + verifyLines.join("<br>"));
            });
            return;
        }
    });

    function resolveTokens(tokenArg, msg) {
        if (!tokenArg || tokenArg.toLowerCase() === "selected") {
            if (!msg.selected || msg.selected.length === 0) return [];
            return msg.selected
                .map(function (s) { return getObj("graphic", s._id); })
                .filter(function (o) { return !!o; });
        }
        return findObjs({ _type: "graphic", _subtype: "token", name: tokenArg });
    }

})();

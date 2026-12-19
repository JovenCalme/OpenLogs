"""Build OpenLogs' Classic raid catalogs from per-product zhCN CASC tables.

Run from the repository root. Only catalog metadata and spell information are
written. The optional logs and WDB are read in place; character and spawn GUIDs
are deliberately excluded from the output.
"""

import argparse
from collections import Counter, defaultdict
import csv
from itertools import pairwise
import json
import math
from pathlib import Path
import re
import shutil
import struct
import subprocess
import time
from urllib.request import urlopen


PRODUCTS = {"titan": "titan", "pandaria": "classic"}
CLASS_FAMILIES = {3, 4, 5, 6, 7, 8, 9, 10, 11, 15, 53, 57, 107, 224}
CONTROL_AURAS = {5, 7, 12, 26, 27, 60, 298, 455}
# Backfill NPC-to-display associations for bosses present in the Titan logs.
# This is a historical cross-reference only. The display, scale factor, M2,
# portrait and texture rows still come from Titan's own CASC data.
WRATH_DB_REF = "8c82943baa1f9e4a86d36ccaedbf46b00714e2da"
WRATH_DB_PATH = f"azerothcore/azerothcore-wotlk/{WRATH_DB_REF}/data/sql/base/db_world"
WRATH_DISPLAY_REFERENCE = (
    "https://github.com/azerothcore/azerothcore-wotlk/blob/"
    f"{WRATH_DB_REF}/data/sql/base/db_world/creature_template_model.sql"
)
TITAN_OBSERVED_BOSSES = {
    724: {24850: 23345, 24892: 26628},
    725: {24882: 22711},
    726: {25038: 22838},
    727: {25165: 23177, 25166: 23334},
    728: {25741: 23404, 25840: 23428},
    729: {25315: 23200},
    744: {33113: 28875},
    745: {33118: 29185},
    746: {33186: 28787},
    747: {33293: 28611},
    1189: {23574: 21630},
    1190: {23576: 21631},
    1191: {23578: 21633},
    1192: {23577: 21632},
    1193: {24239: 22332},
    1194: {23863: 21899},
}
TABLES = {
    "Map": "ID,MapName_lang,InstanceType,Directory,ExpansionID",
    "DungeonEncounter": "ID,MapID,Name_lang,OrderIndex,DifficultyID,SpellIconFileID,CompleteWorldStateID",
    "JournalEncounter": "ID,DungeonEncounterID,JournalInstanceID,Name_lang,OrderIndex",
    "JournalEncounterCreature": "JournalEncounterID,Name_lang,CreatureDisplayInfoID,FileDataID,OrderIndex",
    "JournalEncounterSection": "JournalEncounterID,SpellID,Title_lang,BodyText_lang,IconFileDataID,DifficultyMask",
    "JournalInstance": "ID,MapID,ButtonSmallFileDataID",
    "Creature": "ID,Name_lang,DisplayID",
    "CreatureXDisplayInfo": "CreatureID,CreatureDisplayInfoID,Probability,Scale,OrderIndex",
    "CreatureDisplayInfo": "ID,ModelID,CreatureModelScale,PortraitTextureFileDataID,TextureVariationFileDataID",
    "CreatureModelData": "ID,FileDataID,ModelScale",
    "SpellName": "ID,Name_lang",
    "Spell": "ID,Description_lang,AuraDescription_lang",
    "SpellMisc": "ID,SpellID,DifficultyID,Attributes,RangeIndex,DurationIndex,CastingTimeIndex,SpellIconFileDataID,SchoolMask",
    "SpellEffect": "SpellID,DifficultyID,EffectIndex,Effect,EffectAura,EffectRadiusIndex,ImplicitTarget,EffectTriggerSpell",
    "SpellRange": "ID,RangeMin,RangeMax",
    "SpellRadius": "ID,Radius,RadiusMin,RadiusMax",
    "SpellDuration": "ID,Duration,MaxDuration",
    "SpellCastTimes": "ID,Base,Minimum",
    "SpellXSpellVisual": "SpellID,DifficultyID,SpellVisualID",
    "SpellClassOptions": "SpellID,SpellClassSet",
}


def lychee(*args):
    executable = shutil.which("lycheedev")
    if executable is None:
        raise RuntimeError("Lycheedev is required on PATH")
    shim = Path(executable)
    native = shim.parent / "node_modules/lycheedev/native/windows-amd64/lycheedev.exe"
    if shim.suffix.lower() == ".cmd" and native.is_file():
        executable = str(native)
    for attempt in range(3):
        response = subprocess.run([executable, *args], capture_output=True, encoding="utf-8")
        result = json.loads(response.stdout)
        if result["ok"] and response.returncode == 0:
            return result["data"]
        time.sleep(0.15 * (attempt + 1))
    raise RuntimeError(f"{args}: {result['error']}")


def read_tables(product, build):
    tables = {}
    gaps = {}
    # Pin this extraction to the versioned CDN keys resolved before reading tables.
    for table, columns in TABLES.items():
        result = lychee(
            "data", "db2", "--product", product, "--cdn=cn", "--locale", "zhCN",
            "--build-key", build["build_key"], "--cdn-key", build["cdn_key"],
            table, "--limit", "500000", "--columns", columns,
        )
        if result["truncated"]:
            raise RuntimeError(f"Incomplete export for {product} {table}")
        tables[table] = result["rows"]
        count = result["coverage"].get("gap_summary", {}).get("encrypted_rows", 0)
        if count:
            gaps[table] = count
    return tables, gaps


def read_historical_boss_displays(build):
    def rows(table):
        url = f"https://raw.githubusercontent.com/{WRATH_DB_PATH}/{table}.sql"
        with urlopen(url, timeout=30) as stream:
            for line in stream:
                if line.startswith(b"("):
                    yield line[1:].decode("utf-8").rstrip("\r\n,;")

    def normalized_name(name):
        return "".join(letter for letter in name.casefold() if letter.isalnum())

    titan_english = lychee("data", "db2", "--product", "titan", "--cdn=cn", "--locale", "enUS",
        "--build-key", build["build_key"], "--cdn-key", build["cdn_key"],
        "DungeonEncounter", "--limit", "10000", "--columns", "ID,Name_lang")
    names = {row["ID"]: normalized_name(row["Name_lang"]) for row in titan_english["rows"]}
    candidates = {}
    for line in rows("instance_encounters"):
        encounter_id, credit_type, npc_id, _dungeon, label = line.split(",", 4)
        encounter_id, npc_id = int(encounter_id), int(npc_id)
        if credit_type == "0" and names.get(encounter_id) == normalized_name(label):
            candidates[encounter_id] = npc_id

    wanted = set(candidates.values())
    matching_names = {}
    for line in rows("creature_template"):
        npc_id = int(line.split(",", 1)[0])
        if npc_id not in wanted:
            continue
        tail = line.split(",", 6)[6]
        name = re.match(r"'((?:[^'\\]|\\.)*)'", tail)
        if name:
            matching_names[npc_id] = normalized_name(name[1])

    display_ids = {}
    for line in rows("creature_template_model"):
        npc_id, order, display_id, _scale, _probability, verified_build = line.rstrip(")").split(",")
        npc_id, display_id = int(npc_id), int(display_id)
        if order == "0" and npc_id in wanted and int(verified_build) > 0 and display_id > 0:
            display_ids[npc_id] = display_id

    return {
        encounter_id: (npc_id, display_ids[npc_id]) for encounter_id, npc_id in candidates.items()
        if npc_id in display_ids and matching_names.get(npc_id) == names[encounter_id]
    }


def by_id(rows):
    return {row["ID"]: row for row in rows}


def grouped(rows, field):
    result = defaultdict(list)
    for row in rows:
        result[row[field]].append(row)
    return result


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def read_creature_cache(path):
    if path is None:
        return {}, None
    data = path.read_bytes()
    if len(data) < 32 or data[:4] != b"BOMW" or data[8:12] != b"NChz":
        raise ValueError("Expected the Titan zhCN Creature Query WDB")
    build = struct.unpack_from("<I", data, 4)[0]
    if build != 69815:
        raise ValueError(f"Creature Query layout is verified for Titan build 69815, got {build}")
    creatures = {}
    pos = 24
    while pos + 8 <= len(data):
        npc_id, length = struct.unpack_from("<II", data, pos)
        pos += 8
        if npc_id == length == 0:
            break
        row = data[pos:pos + length]
        if len(row) != length:
            raise ValueError(f"Truncated Creature Query WDB record {npc_id}")
        pos += length
        # This build writes the first localized creature name after the 15-byte
        # lengths header, then the 30-byte flags/type/proxy block before displays.
        end = row.find(b"\0", 15)
        model = end + 31
        if end < 16 or model + 8 > len(row):
            continue
        display_count, total_probability = struct.unpack_from("<If", row, model)
        if not 0 < display_count <= 8 or not 0 < total_probability <= 8 or model + 8 + 12 * display_count > len(row):
            continue
        try:
            name = row[15:end].decode("utf-8")
        except UnicodeError:
            continue
        variants = [struct.unpack_from("<Iff", row, model + 8 + index * 12) for index in range(display_count)]
        if all(i > 0 and 0 < scale <= 30 and 0 <= chance <= 1 for i, scale, chance in variants):
            creatures[npc_id] = (name, sorted(variants, key=lambda row: -row[2]))
    if pos != len(data):
        raise ValueError("Unexpected Creature Query WDB trailing bytes")
    return creatures, build


def log_evidence(paths, encounters):
    npcs = defaultdict(dict)
    names = defaultdict(Counter)
    difficulty_spells = defaultdict(set)
    for path in paths:
        current = None
        difficulty = 0
        with path.open(encoding="utf-8-sig") as file:
            for line in file:
                timestamp, sep, payload = line.rstrip("\r\n").partition("  ")
                if not sep or not timestamp:
                    continue
                event = payload.split(",", 1)[0]
                if event == "ENCOUNTER_START":
                    row = next(csv.reader([payload]))
                    try:
                        current, difficulty, map_id = int(row[1]), int(row[3]), int(row[5])
                    except (ValueError, IndexError):
                        current = None
                    if current is not None and (current not in encounters or encounters[current]["mapId"] != map_id):
                        current = None
                    continue
                if event == "ENCOUNTER_END":
                    current = None
                if current is None or not event.startswith(("SPELL_", "RANGE_", "SWING_", "DAMAGE_")):
                    continue
                row = next(csv.reader([payload]))
                for offset in (1, 5):
                    if offset + 2 >= len(row):
                        continue
                    guid = row[offset].split("-")
                    if len(guid) != 7 or guid[0] not in {"Creature", "Vehicle"} or not guid[5].isdigit():
                        continue
                    try:
                        hostile = int(row[offset + 2], 16) & 0x40
                    except ValueError:
                        hostile = False
                    if not hostile:
                        continue
                    npc_id = int(guid[5])
                    if not npc_id or not row[offset + 1] or row[offset + 1] == "nil":
                        continue
                    npc = npcs[current].setdefault(npc_id, {"name": row[offset + 1], "spellIds": set()})
                    if offset == 1 and len(row) > 10 and row[9].isdigit() and not event.startswith("SWING_"):
                        spell_id = int(row[9])
                        if spell_id:
                            npc["spellIds"].add(spell_id)
                if len(row) > 11 and row[9].isdigit() and row[11].startswith("0x") and not event.startswith("SWING_"):
                    spell_id = int(row[9])
                    if spell_id and row[10] and row[10] != "nil":
                        names[spell_id][row[10]] += 1
                        difficulty_spells[(current, difficulty)].add(spell_id)
    return npcs, names, difficulty_spells


def build_catalog(tables, wdb, logs, game, historical):
    maps = {
        row["ID"]: {"name": row["MapName_lang"], "directory": row["Directory"], "encounterIds": []}
        for row in tables["Map"] if row["InstanceType"] == 2
    }
    encounters = {}
    completion_states = {}
    for row in tables["DungeonEncounter"]:
        map_id = row["MapID"]
        if map_id not in maps or row["Name_lang"].endswith(" DNT"):
            continue
        encounter = {
            "mapId": map_id, "name": row["Name_lang"], "order": row["OrderIndex"],
            "spellIds": [], "npcs": [],
        }
        if row["SpellIconFileID"] > 0:
            encounter["iconFileId"] = row["SpellIconFileID"]
        encounters[row["ID"]] = encounter
        completion_states[row["ID"]] = row["CompleteWorldStateID"]
        maps[map_id]["encounterIds"].append(row["ID"])
    maps = {key: value for key, value in maps.items() if value["encounterIds"]}
    for raid_map in maps.values():
        raid_map["encounterIds"].sort(key=lambda i: (encounters[i]["order"], i))

    npc_evidence, spell_names, difficulty_spells = log_evidence(logs, encounters)
    journal_creatures = grouped(tables["JournalEncounterCreature"], "JournalEncounterID")
    journal_sections = grouped(tables["JournalEncounterSection"], "JournalEncounterID")
    journal_instances = by_id(tables["JournalInstance"])
    encounters_by_name = defaultdict(list)
    for encounter_id, encounter in encounters.items():
        encounters_by_name[(encounter["mapId"], encounter["name"])].append(encounter_id)
    creatures_by_name = grouped(tables["Creature"], "Name_lang")
    creature_displays = grouped(tables["CreatureXDisplayInfo"], "CreatureID")
    displays = by_id(tables["CreatureDisplayInfo"])
    models = by_id(tables["CreatureModelData"])
    spell_titles = by_id(tables["SpellName"])
    journal_spells = {}

    def model_info(npc, display_id, display_scale, source):
        if display_id not in displays:
            return
        row = displays[display_id]
        model = models.get(row["ModelID"], {})
        npc.update(displayId=display_id, displaySource=source)
        if model.get("FileDataID", 0) > 0:
            npc["modelFileId"] = model["FileDataID"]
            scale = display_scale * row["CreatureModelScale"] * model["ModelScale"]
            if math.isfinite(scale) and scale > 0:
                npc["scale"] = round(scale, 5)
        if row["PortraitTextureFileDataID"] > 0:
            npc["portraitFileId"] = row["PortraitTextureFileDataID"]
        texture_ids = row["TextureVariationFileDataID"]
        if any(i > 0 for i in texture_ids):
            npc["textureFileIds"] = texture_ids

    journal_by_encounter = {}
    for journal in tables["JournalEncounter"]:
        encounter_id = journal["DungeonEncounterID"]
        if encounter_id in encounters:
            journal_by_encounter[encounter_id] = journal
        else:
            # Classic can leave DungeonEncounterID unset. Match within the
            # official map and allow logged difficulty variants only when they
            # share the encounter's ordering and completion state (e.g. Ra-den).
            instance = journal_instances.get(journal["JournalInstanceID"], {})
            candidates = encounters_by_name[(instance.get("MapID"), journal["Name_lang"])]
            same_boss = len({(encounters[i]["order"], completion_states[i]) for i in candidates}) == 1
            if len(candidates) == 1 or (same_boss and completion_states[candidates[0]] != 0):
                for candidate in candidates:
                    journal_by_encounter.setdefault(candidate, journal)

    for encounter_id, journal in journal_by_encounter.items():
        encounter = encounters[encounter_id]
        encounter["journalEncounterId"] = journal["ID"]
        for row in sorted(journal_creatures[journal["ID"]], key=lambda it: it["OrderIndex"]):
            if not row["Name_lang"]:
                continue
            npc = {"name": row["Name_lang"], "role": "boss"}
            display_id = row["CreatureDisplayInfoID"]
            candidates = [creature for creature in creatures_by_name[npc["name"]] if display_id in creature["DisplayID"]]
            if len(candidates) == 1:
                npc["npcId"] = candidates[0]["ID"]
            model_info(npc, display_id, 1, "journal")
            if row["FileDataID"] > 0:
                npc["portraitFileId"] = row["FileDataID"]
            encounter["npcs"].append(npc)
        referenced = set()
        for row in journal_sections[journal["ID"]]:
            known_id = row["SpellID"]
            if known_id > 0:
                referenced.add(known_id)
                journal_spells.setdefault(known_id, row)
            # Numeric references in JournalEncounterSection include effects,
            # ranges, durations and links even when the explicit SpellID is zero.
            # A section may reference multiple spells; only reuse its text as
            # a tooltip fallback when the DB2 spell has the same localized name.
            refs = map(int, re.findall(r"(?:\$(?:@spell(?:name|desc|tooltip))?|\|Hspell:)([1-9][0-9]+)(?:[A-Za-z]|[:|])", row["BodyText_lang"]))
            for spell_id in refs:
                spell = spell_titles.get(spell_id)
                if not spell:
                    continue
                referenced.add(spell_id)
                if spell["Name_lang"] == row["Title_lang"]:
                    journal_spells.setdefault(spell_id, row)
        if referenced:
            encounter["journalReferencedSpellIds"] = sorted(referenced)
            encounter["spellIds"].extend(referenced)

    for encounter_id, observed in npc_evidence.items():
        encounter = encounters[encounter_id]
        known_displays = TITAN_OBSERVED_BOSSES.get(encounter_id, {}) if game == "titan" else {}
        for npc_id, evidence in sorted(observed.items()):
            npc = {"npcId": npc_id, "name": evidence["name"], "spellIds": sorted(evidence["spellIds"])}
            npc["role"] = "boss" if npc["name"] == encounter["name"] or npc_id in known_displays else "mob"
            encounter["spellIds"].extend(npc["spellIds"])
            db2 = sorted(creature_displays[npc_id], key=lambda row: (row["OrderIndex"], -row["Probability"]))
            if db2:
                model_info(npc, db2[0]["CreatureDisplayInfoID"], db2[0]["Scale"], "db2")
            if "modelFileId" not in npc and npc_id in wdb and wdb[npc_id][0] == npc["name"]:
                display_id, scale, _ = wdb[npc_id][1][0]
                model_info(npc, display_id, scale, "local-wdb")
            if "modelFileId" not in npc and npc_id in known_displays:
                model_info(npc, known_displays[npc_id], 1, "wrath-reference")
            encounter["npcs"].append(npc)

    for (encounter_id, difficulty), ids in sorted(difficulty_spells.items()):
        encounters[encounter_id].setdefault("observedSpellIdsByDifficulty", {})[difficulty] = sorted(ids)
    for encounter_id, (npc_id, display_id) in historical.items():
        encounter = encounters.get(encounter_id)
        if encounter is None or encounter["npcs"]:
            continue
        npc = {"npcId": npc_id, "name": encounter["name"], "role": "boss"}
        model_info(npc, display_id, 1, "wrath-reference")
        if npc.get("modelFileId"):
            encounter["npcs"].append(npc)
    for encounter in encounters.values():
        encounter["spellIds"] = sorted(set(encounter["spellIds"]))
        encounter["npcs"].sort(key=lambda npc: npc["role"] != "boss")
        if not encounter["npcs"]:
            encounter["npcs"].append({"name": encounter["name"], "role": "boss"})

    selected = set(spell_names) | {spell for encounter in encounters.values() for spell in encounter["spellIds"]}
    spells = make_spells(tables, selected, spell_names, journal_spells)
    return maps, encounters, spells


def make_spells(tables, ids, observed, journal):
    names = by_id(tables["SpellName"])
    descriptions = by_id(tables["Spell"])
    misc = preferred_misc(tables["SpellMisc"])
    ranges = by_id(tables["SpellRange"])
    radii = by_id(tables["SpellRadius"])
    durations = by_id(tables["SpellDuration"])
    cast_times = by_id(tables["SpellCastTimes"])
    effects = grouped(tables["SpellEffect"], "SpellID")
    visuals = grouped(tables["SpellXSpellVisual"], "SpellID")
    spells = {}
    for spell_id in sorted(ids):
        section = journal.get(spell_id, {})
        name = names.get(spell_id, {}).get("Name_lang") or section.get("Title_lang")
        if not name and spell_id in observed:
            name = observed[spell_id].most_common(1)[0][0]
        if not name:
            continue
        spell = {"name": name}
        description = descriptions.get(spell_id, {})
        for target, field in [("description", "Description_lang"), ("auraDescription", "AuraDescription_lang")]:
            if description.get(field):
                spell[target] = description[field]
        if section.get("BodyText_lang"):
            spell["journalDescription"] = section["BodyText_lang"]
        icon = misc.get(spell_id, {}).get("SpellIconFileDataID") or section.get("IconFileDataID")
        if icon:
            spell["iconFileId"] = icon
        if row := misc.get(spell_id):
            if range_row := ranges.get(row["RangeIndex"]):
                spell["rangeMin"], spell["rangeMax"] = range_row["RangeMin"][0], range_row["RangeMax"][0]
                if range_row["RangeMax"][1] != spell["rangeMax"] or range_row["RangeMin"][1] != spell["rangeMin"]:
                    spell["friendlyRange"] = [range_row["RangeMin"][1], range_row["RangeMax"][1]]
            if duration := durations.get(row["DurationIndex"]):
                spell["durationMs"] = duration["Duration"]
            if cast := cast_times.get(row["CastingTimeIndex"]):
                spell["castMs"] = cast["Base"]
            spell["schoolMask"] = row["SchoolMask"]
        effect_rows = []
        for row in sorted(effects[spell_id], key=lambda value: (value["DifficultyID"], value["EffectIndex"])):
            effect = {
                "difficulty": row["DifficultyID"], "index": row["EffectIndex"], "type": row["Effect"],
                "targets": row["ImplicitTarget"],
            }
            if row["EffectAura"]:
                effect["aura"] = row["EffectAura"]
            if row["EffectTriggerSpell"]:
                effect["triggerSpellId"] = row["EffectTriggerSpell"]
            radius_values = [radii.get(i, {}).get("Radius", 0) for i in row["EffectRadiusIndex"]]
            if any(radius_values):
                effect["radii"] = radius_values
            effect_rows.append(effect)
        if effect_rows:
            spell["effects"] = effect_rows
            default_radii = [radius for value in effect_rows if value["difficulty"] == 0 for radius in value.get("radii", [])]
            if any(default_radii):
                spell["radius"] = max(default_radii)
        visual_ids = sorted({value["SpellVisualID"] for value in visuals[spell_id] if value["SpellVisualID"] > 0})
        if visual_ids:
            spell["visualIds"] = visual_ids
        spells[spell_id] = spell
    return spells


def preferred_misc(rows):
    selected = {}
    for row in rows:
        old = selected.get(row["SpellID"])
        if old is None or (old["DifficultyID"] != 0 and row["DifficultyID"] == 0):
            selected[row["SpellID"]] = row
    return selected


def deltas(ids):
    return [b - a for a, b in pairwise([0, *sorted(ids)])]


def write_class_tables(out, game, tables):
    families = {}
    for row in tables["SpellClassOptions"]:
        if row["SpellClassSet"] in CLASS_FAMILIES:
            families[row["SpellID"]] = row["SpellClassSet"]
    controls = {row["SpellID"] for row in tables["SpellEffect"] if row["EffectAura"] in CONTROL_AURAS}
    write_json(out / f"{game}-spell-classes.json", {
        "classSpells": deltas(families), "crowdControl": deltas(controls & families.keys()),
        "families": [families[i] for i in sorted(families)],
    })
    channels = [i for i, row in preferred_misc(tables["SpellMisc"]).items() if row["Attributes"][1] & 0x44]
    write_json(out / f"{game}-channel-spells.json", {"ids": deltas(channels)})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", choices=PRODUCTS, required=True)
    parser.add_argument("--log", type=Path, action="append", default=[])
    parser.add_argument("--creature-cache", type=Path)
    parser.add_argument("--historical-npc-reference", action="store_true")
    parser.add_argument("--out", type=Path, default=Path("ui/public/game-data/classic-clients"))
    args = parser.parse_args()
    if (args.creature_cache or args.historical_npc_reference) and args.game != "titan":
        parser.error("The optional creature cache and Wrath NPC cross-reference are specific to Titan")
    product = PRODUCTS[args.game]
    build = lychee("data", "build-info", "--product", product, "--cdn=cn", "--locale", "zhCN")
    tables, gaps = read_tables(product, build)
    wdb, cache_build = read_creature_cache(args.creature_cache)
    historical = read_historical_boss_displays(build) if args.historical_npc_reference else {}
    maps, encounters, spells = build_catalog(tables, wdb, args.log, args.game, historical)
    args.out.mkdir(parents=True, exist_ok=True)
    source = {"product": build["product"], "region": "cn", "kind": "CASC CDN",
              "buildKey": build["build_key"], "cdnKey": build["cdn_key"],
              "hotfixesApplied": False, "encryptedRows": gaps,
              "journalEncounters": len(tables["JournalEncounter"]), "combatLogCount": len(args.log)}
    if cache_build:
        source["creatureCacheBuild"] = cache_build
    if args.game == "titan":
        source["historicalDisplayReference"] = WRATH_DISPLAY_REFERENCE
    write_json(args.out / f"{args.game}.json", {
        "build": build["version"], "locale": "zhCN", "source": source,
        "maps": dict(sorted(maps.items())), "encounters": dict(sorted(encounters.items())), "spells": spells,
    })
    write_class_tables(args.out, args.game, tables)
    with_models = sum(any("modelFileId" in npc and npc["role"] == "boss" for npc in encounter["npcs"]) for encounter in encounters.values())
    print(f"{args.game} {build['version']}: {len(maps)} raids, {len(encounters)} encounters, "
          f"{with_models} with a boss model, {len(spells)} spells")


if __name__ == "__main__":
    main()

"""Export zhCN spell text and difficulty-specific cast ranges for Classic combat logs."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import json
from pathlib import Path
import re
import runpy


tools = runpy.run_path(str(Path(__file__).with_name("extract-classic-raid-data.py")))
lychee = tools["lychee"]
PRODUCTS = tools["PRODUCTS"]
TABLES = {
    "SpellName": "ID,Name_lang",
    "Spell": "ID,Description_lang,AuraDescription_lang",
    "SpellMisc": "SpellID,DifficultyID,RangeIndex,DurationIndex",
    "SpellRange": "ID,Flags,RangeMin,RangeMax,DisplayName_lang",
    "SpellDuration": "ID,Duration",
    "SpellEffect": "SpellID,DifficultyID,EffectIndex,EffectAura,EffectAuraPeriod,EffectBasePoints,EffectBasePointsF,EffectRealPointsPerLevel,EffectDieSides,EffectBonusCoefficient,Coefficient,Variance,BonusCoefficientFromAP,EffectPointsPerResource,ResourceCoefficient,EffectRadiusIndex",
    "SpellRadius": "ID,Radius",
}
SPELL_LINE = re.compile(r"^\S+ \S+  (?:SPELL_|RANGE_|DAMAGE_SHIELD|DAMAGE_SPLIT)")
SPELL_REFERENCE = re.compile(r"\$@(?:spelldesc|spellaura|auradesc|spellname)(\d+)|\$(\d+)[a-zA-Z]")
EFFECT_VALUE = re.compile(r"\$(\d*)([sSwWtaA])(\d+)(%?)")


def logged_spells(logs):
    spells = {}
    for path in logs:
        with path.open(encoding="utf-8-sig") as stream:
            for line in stream:
                match = SPELL_LINE.match(line)
                if not match:
                    continue
                fields = next(csv.reader([line.split("  ", 1)[1]]))
                if len(fields) > 10 and fields[9].isdigit() and fields[10] != "nil":
                    spells.setdefault(int(fields[9]), fields[10])
    return spells


def export(game, logs, directory):
    observed = logged_spells(logs)
    pinned = json.loads((directory / f"{game}.json").read_bytes())
    source = pinned["source"]
    args = ("data", "db2", "--product", PRODUCTS[game], "--cdn=cn", "--locale", "zhCN",
            "--build-key", source["buildKey"], "--cdn-key", source["cdnKey"])

    def fetch(table):
        data = lychee(*args, table, "--limit", "500000", "--columns", TABLES[table])
        if data["truncated"]:
            raise RuntimeError(f"{game} {table} was truncated")
        return table, data["rows"]

    with ThreadPoolExecutor(max_workers=3) as pool:
        tables = dict(pool.map(fetch, TABLES))
    names, texts, ranges, durations = (
        {row["ID"]: row for row in tables[table]} for table in ("SpellName", "Spell", "SpellRange", "SpellDuration")
    )
    variants = defaultdict(dict)
    for row in tables["SpellMisc"]:
        variants[row["SpellID"]][row["DifficultyID"]] = row
    effects = {(row["SpellID"], row["EffectIndex"] + 1): row for row in tables["SpellEffect"] if row["DifficultyID"] == 0}
    radii = {row["ID"]: row["Radius"] for row in tables["SpellRadius"]}

    def effect_text(text, spell_id):
        def substitute(match):
            reference, kind, index, unit = match.groups()
            row = effects.get((int(reference or spell_id), int(index)))
            if row is None:
                return match[0]
            if kind.lower() == "a":
                values = {radii.get(value, 0) for value in row["EffectRadiusIndex"]} - {0}
                if len(values) == 1:
                    return f"{values.pop():g}{unit}"
            if kind == "t" and row["EffectAuraPeriod"] > 0:
                return f"{row['EffectAuraPeriod'] / 1000:g}{unit}"
            scaling = ("EffectBasePointsF", "EffectRealPointsPerLevel", "EffectBonusCoefficient",
                       "Coefficient", "Variance", "BonusCoefficientFromAP")
            # Titan stores fixed aura amounts as base points plus a one-sided die.
            # Leave random rolls and amounts that depend on the caster unresolved.
            if game == "titan" and kind.lower() in ("s", "w") and row["EffectAura"]:
                variable = (*scaling, "EffectPointsPerResource", "ResourceCoefficient")
                amount = row["EffectBasePoints"] + row["EffectDieSides"]
                if amount and row["EffectDieSides"] in (0, 1) and not any(row[key] for key in variable):
                    return f"{abs(amount):g}{unit}"
                return match[0]
            if (kind.lower() == "s" and unit == "%" and row["EffectAura"]
                    and not row["EffectDieSides"] and not any(row[key] for key in scaling)):
                return f"{row['EffectBasePoints']:g}%"
            return match[0]
        return EFFECT_VALUE.sub(substitute, text)

    # A log sample cannot enumerate all ranks, consumables and world buffs.
    pending = set(observed)
    # Starting buffs may never generate an event during the fight.
    root = Path(__file__).resolve().parents[2] / "crates/openlogs-gamedata/data"
    preparation = json.loads((root / "preparation.json").read_bytes())[game]
    cooldowns = json.loads((root / f"{game}-cooldowns.json").read_bytes())
    pending.update(map(int, preparation["auras"]))
    pending.update(entry["spell_id"] for entry in cooldowns["cooldowns"])
    if game == "titan":
        pending.update(variants)
    pending.update(int(value) for value in pinned["spells"])
    spells = {}
    while pending:
        spell_id = pending.pop()
        if spell_id in spells:
            continue
        name = names.get(spell_id, {}).get("Name_lang") or observed.get(spell_id)
        if not name:
            continue
        spell = {"name": name}
        for from_key, to_key in (("Description_lang", "description"), ("AuraDescription_lang", "auraDescription")):
            text = texts.get(spell_id, {}).get(from_key)
            if text and text.strip():
                spell[to_key] = effect_text(text, spell_id)
                pending.update(int(a or b) for a, b in SPELL_REFERENCE.findall(text))
        cast_ranges = {}
        for difficulty, row in variants.get(spell_id, {}).items():
            if range_row := ranges.get(row["RangeIndex"]):
                lo, hi = range_row["RangeMin"], range_row["RangeMax"]
                label = range_row["DisplayName_lang"]
                self_only = int(label in ("自身", "Self") or row["RangeIndex"] == 1)
                anywhere = "任意地点" in label or "Anywhere" in label
                maximum = [None if anywhere and value == 50000 else value for value in hi]
                cast_ranges[difficulty] = [self_only, range_row["Flags"], lo[0], maximum[0], lo[1], maximum[1]]
            if difficulty == 0 and (duration := durations.get(row["DurationIndex"])):
                spell["durationMs"] = duration["Duration"]
        if cast_ranges:
            spell["castRanges"] = cast_ranges
        spells[spell_id] = spell

    target = directory / f"{game}-spell-tooltips.json"
    target.write_text(json.dumps({"build": pinned["build"], "game": game, "locale": "zhCN",
                                  "spells": dict(sorted(spells.items()))},
                                 ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    coverage = [spells.get(spell, {}) for spell in observed]
    print(game, pinned["build"], len(observed), len(spells),
          sum("description" in row or "auraDescription" in row for row in coverage),
          sum("castRanges" in row for row in coverage))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game", choices=PRODUCTS, required=True)
    parser.add_argument("--log", type=Path, action="append", default=[])
    parser.add_argument("--out", type=Path, default=Path("ui/public/game-data/classic-clients"))
    args = parser.parse_args()
    if args.game != "titan" and not args.log:
        parser.error("--log is required for Pandaria")
    export(args.game, args.log, args.out)

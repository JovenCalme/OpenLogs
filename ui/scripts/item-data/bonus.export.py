"""Convert zhCN LycheeDev DB2 result envelopes to CSV and build tooltip data."""

import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path


BUILDS = { "retail": "12.1.7.71423", "forever": "1.60.1.71427" }
TABLES = (
    "ItemBonus", "ItemBonusListGroupEntry", "ItemNameDescription", "ItemSparse",
    "ItemLimitCategory", "ItemLimitCategoryCondition",
)
OPTIONAL = ("ItemScalingConfig",)


def convert_to_csv(source, destination):
    envelope = json.loads(source.read_text(encoding="utf-8-sig"))
    if not envelope["ok"] or envelope["data"]["coverage"]["truncated"]:
        raise ValueError(f"Incomplete DB2 export: {source}")
    data = envelope["data"]
    rows = data["rows"]
    with destination.open("w", encoding="utf-8", newline="") as output:
        writer = csv.writer(output)
        if rows:
            columns = list(rows[0])
            writer.writerow(columns)
            writer.writerows(
                (json.dumps(row.get(column), ensure_ascii=False) for column in columns)
                for row in rows
            )
    return { "rows": len(rows), "encryptedRows": data["coverage"].get("gap_summary", {}).get("encrypted_rows", 0) }


def read_rows(path):
    with path.open(encoding="utf-8", newline="") as source:
        for row in csv.DictReader(source):
            yield { column: json.loads(cell) for column, cell in row.items() }


def visible_text(text):
    text = re.sub(r"\|(?:c[\da-f]{8}|cn[A-Za-z0-9_]+:|r|n)", " ", text, flags=re.I)
    text = " ".join(text.split())
    return text if text and not re.search(r"[|$%<>]", text) else None


def build_tooltips(tables, build):
    descriptions = {row["ID"]: visible_text(row["Description_lang"]) for row in tables["ItemNameDescription"]}
    categories = {row["ID"]: row for row in tables["ItemLimitCategory"]}
    conditional_categories = {row["ParentItemLimitCategoryID"] for row in tables["ItemLimitCategoryCondition"]}
    scaling = {row["ID"]: row for row in tables.get("ItemScalingConfig", [])}
    upgrade_groups = defaultdict(list)
    for row in tables["ItemBonusListGroupEntry"]:
        if row["SequenceValue"] > 0:
            upgrade_groups[row["ItemBonusListGroupID"]].append(row)

    def apply_category(entry, category_id):
        if category_id <= 0:
            return
        entry["limitCategory"] = category_id
        category = categories.get(category_id)
        if category and category["Flags"] & 1:
            name = visible_text(category["Name_lang"])
            if name:
                entry["limitName"] = name
            if category_id not in conditional_categories and category["Quantity"] > 0:
                entry["limitCount"] = category["Quantity"]

    bonus = defaultdict(dict)
    ordered = sorted(tables["ItemBonus"], key=lambda row: (row["OrderIndex"], row["ID"]))
    for row in ordered:
        bonus_id, kind = row["ParentItemBonusListID"], row["Type"]
        first, second, *_ = row["Value"]
        entry = bonus[bonus_id]
        if kind == 2 and first >= 0 and second != 0:
            entry.setdefault("extraStats", []).append([first, second])
        elif kind == 3 and 0 <= first <= 8:
            entry.setdefault("quality", first)
        elif kind == 4 and descriptions.get(first):
            entry.setdefault("source", descriptions[first])
        elif kind == 25 and first >= 0:
            entry.setdefault("statChoices", []).append(first)
        elif kind == 34 and first > 0:
            group = upgrade_groups[first]
            rank = {r["SequenceValue"] for r in group if r["ItemBonusListID"] == bonus_id}
            if len(rank) == 1:
                level = rank.pop()
                track = {"id": first, "level": level}
                active = {r["SequenceValue"] for r in group if not r["Flags"] & 1}
                if active and level in active and active == set(range(1, max(active) + 1)):
                    track["max"] = max(active)
                entry.setdefault("track", track)
        elif kind == 35:
            apply_category(entry, first)
        elif kind == 49 and first in scaling and scaling[first]["RequiredLevel"] > 0:
            entry.setdefault("requiredLevel", scaling[first]["RequiredLevel"])

    items = {}
    for row in tables["ItemSparse"]:
        if row["InventoryType"] <= 0:
            continue
        entry = {"quality": row["OverallQualityID"]}
        if row["RequiredLevel"] > 0:
            entry["requiredLevel"] = row["RequiredLevel"]
        if row["SellPrice"] > 0:
            entry["sellPrice"] = row["SellPrice"]
        if row["MaxCount"] > 0:
            entry["maxOwned"] = row["MaxCount"]
        # ItemSparse Flags[0] holds the per-item unique-equipped bit. MaxCount is an inventory limit.
        if row["Flags"][0] & 0x00080000:
            entry["unique"] = True
        apply_category(entry, row["LimitCategory"])
        source = descriptions.get(row["ItemNameDescriptionID"])
        if source:
            entry["source"] = source
        if row.get("MaxDurability", 0) > 0:
            entry["durability"] = row["MaxDurability"]
        items[row["ID"]] = entry
    return { "build": build, "bonus": {i: entry for i, entry in bonus.items() if entry}, "items": items }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="LycheeDev DB2 JSON envelopes named GAME-TABLE.json")
    parser.add_argument("csv", type=Path, help="intermediate CSV and coverage directory")
    parser.add_argument("output", type=Path, help="destination directory for bonus-GAME.json")
    parser.add_argument("--retail-build", default=BUILDS["retail"])
    parser.add_argument("--forever-build", default=BUILDS["forever"])
    args = parser.parse_args()
    args.csv.mkdir(parents=True, exist_ok=True)
    args.output.mkdir(parents=True, exist_ok=True)
    for game in BUILDS:
        tables, coverage = {}, {}
        for table in (*TABLES, *OPTIONAL):
            leaf = f"{game}-{table}"
            source = args.source / f"{leaf}.json"
            if table in OPTIONAL and not source.exists():
                continue
            destination = args.csv / f"{leaf}.csv"
            coverage[table] = convert_to_csv(source, destination)
            tables[table] = list(read_rows(destination))
        data = build_tooltips(tables, getattr(args, f"{game}_build"))
        (args.output / f"bonus-{game}.json").write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n",
            encoding="utf-8",
        )
        coverage["coveredBonusIds"] = len(data["bonus"])
        coverage["items"] = len(data["items"])
        (args.csv / f"{game}-coverage.json").write_text(
            json.dumps(coverage, indent=2) + "\n", encoding="utf-8",
        )


if __name__ == "__main__":
    main()

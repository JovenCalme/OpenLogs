"""Bake the original Karazhan WMO decks independently for each Classic client."""

import argparse
import importlib.util
import json
from pathlib import Path


MODULE = importlib.util.spec_from_file_location(
    "classic_scenes", Path(__file__).with_name("pack-classic-native-scenes.py")
)
SCENES = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(SCENES)

# These height intervals keep the traversable native decks in WMO 108559.
# Shared groups such as the stables, opera and library cross several UI floors.
FLOORS = {
    350: {19619: (45, 60), 19622: (44, 67), 19648: (49, 62), 19651: (48, 58),
          19686: (46, 66), 22149: (49, 61)},
    351: {19621: (75, 86), 19686: (67, 84), 19698: (74, 85)},
    352: {19649: (52, 79), 19650: (66, 88), 19652: (77, 88)},
    353: {19625: (91, 103), 19626: (91, 103), 19627: (90, 103), 19628: (90, 103),
          19629: (91, 107), 19633: (91, 102), 19634: (78, 104), 19635: (78, 100),
          19636: (90, 103), 19637: (89, 104), 19640: (93, 105), 19650: (89, 103),
          19652: (89, 103), 19747: (91, 101), 19748: (90, 105), 22148: (78, 103)},
    354: {19634: (105, 118)},
    355: {19620: (89, 124), 19634: (119, 134), 19638: (124, 134), 19639: (113, 131),
          19641: (91, 102), 19643: (90, 110), 19646: (93, 113), 19647: (106, 127),
          20096: (91, 97)},
    356: {19620: (102, 139.9), 19644: (124, 139.9), 19645: (109, 139.9), 19647: (106, 128)},
    357: {19644: (139.9, 155.5), 19645: (139.9, 155.5)},
    358: {19644: (155, 168), 19656: (160, 174), 19657: (161, 183), 19685: (155, 193),
          20099: (156, 177), 20100: (164, 180)},
    359: {19675: (223, 236), 19677: (210, 225), 19678: (200, 219), 19681: (231, 246),
          19685: (198, 234)},
    360: {19679: (178, 207), 19680: (178, 195)},
    361: {19676: (239, 254), 19685: (233, 255)},
    362: {19682: (276, 298), 19683: (277, 295), 19685: (269, 295)},
    363: {19620: (220, 238), 19658: (220, 236), 19661: (231, 240),
          19664: (230, 241), 20085: (231, 244)},
    364: {19659: (244, 264), 19662: (246, 259), 19663: (244, 264),
          19664: (243, 259), 19665: (248, 260)},
    365: {19620: (260, 274), 19664: (260, 273), 19674: (264, 272)},
    366: {19620: (270, 286), 19660: (272, 281), 19664: (270, 274), 19666: (274, 282),
          19667: (274, 282), 19668: (274, 282), 19669: (274, 282), 19670: (274, 282),
          19671: (274, 282), 19672: (274, 282), 19684: (270, 289)},
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("floors", nargs="*", type=int)
    args = parser.parse_args()
    data = json.loads((args.scratch / "native.json").read_bytes())
    assignments = json.loads((args.scratch / "assignments.json").read_text(encoding="utf-8-sig"))["data"]["rows"]
    model, = data["models"]
    placement, = model["placements"]
    if (data["mapId"], data["wdtId"], model["id"], placement["uniqueId"]) != (532, 834192, 108559, 622229):
        raise ValueError("Karazhan WDT/WMO placement does not match the pinned map")

    args.output.mkdir(parents=True, exist_ok=True)
    catalogue = args.output / "catalogue.json"
    version = data["version"]
    previous = json.loads(catalogue.read_bytes()) if catalogue.is_file() else dict(build=version, maps=[])
    if previous["build"] != version:
        raise ValueError("Existing scenes come from a different game build")
    indices = {group["groupId"]: group["index"] for group in model["groups"]}
    maps = {entry["uiMapId"]: entry for entry in previous["maps"]}
    for ui_map in args.floors or FLOORS:
        rows = [row for row in assignments if row["mapid"] == 532 and row["uimapid"] == ui_map]
        if set(FLOORS[ui_map]) != {row["wmogroupid"] for row in rows}:
            raise ValueError(f"WMO group assignment changed on Karazhan floor {ui_map}")
        north_min, west_min, _, north_max, west_max, _ = next(row["region"] for row in rows if row["orderindex"] == 0)
        bounds = (-west_max, north_min, -west_min, north_max)
        levels = {indices[group]: interval for group, interval in FLOORS[ui_map].items()}
        stem = f"karazhan-{ui_map}"
        metrics = SCENES.bake_room(model, bounds, levels, args.scratch / "mat",
                                   args.output / f"{stem}.json", args.output / f"{stem}.webp")
        maps[ui_map] = dict(mesh=stem, texture=stem, directory=SCENES.map_directory(data),
                            bounds=list(bounds), uiMapId=ui_map, instanceId=532)
        print(stem, metrics, flush=True)
    SCENES.write_json(catalogue, dict(build=version, maps=list(maps.values())))
    SCENES.write_json(args.output / "source-karazhan.json", dict(
        product=data["product"], build=version, buildKey=data["buildKey"], wdt=data["wdtId"],
        wmo=[dict(root=model["id"], placements=model["placements"], groups=[
            dict(index=group["index"], fileId=group["id"], groupId=group["groupId"], name=group.get("name"))
            for group in model["groups"] if any(group["groupId"] in FLOORS[ui_map] for ui_map in maps)
        ])],
        alignment="client UiMapAssignment and native WMO deck elevations", textureSize=[2048, 2048],
    ))


if __name__ == "__main__":
    main()

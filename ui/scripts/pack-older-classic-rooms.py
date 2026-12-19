"""Bake the original Blackwing Lair, Naxxramas and Temple of Ahn'Qiraj decks."""

import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np


MODULE = importlib.util.spec_from_file_location(
    "classic_scenes", Path(__file__).with_name("pack-classic-native-scenes.py")
)
SCENES = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(SCENES)

PLACEMENTS = {
    "blackwing-lair": (469, 780178, {108348: 570872}),
    "naxxramas": (533, 827115, {110251: 631815, 110048: 651751}),
    "aq-temple": (531, 775840, {109057: 3023044}),
}

# Bounds are read from the pinned build's UiMapAssignment probe. Each interval
# selects the traversable deck of its assigned MOGP group in world elevation.
FLOORS = {
    287: {15175: (390, 410), 15181: (396, 414), 15182: (407, 422),
          15183: (408, 417), 15185: (408, 421)},
    288: {15185: (421, 434), 15186: (428, 445), 15187: (419, 443), 15188: (439, 445)},
    289: {15188: (444, 458), 19133: (443, 460), 19134: (448, 466),
          19135: (464, 478), 19136: (465, 488)},
    290: {15174: (469, 488), 15178: (468, 487), 19132: (468, 487),
          19135: (464, 477), 19136: (471, 488), 19137: (476, 487),
          19138: (476, 489), 19139: (476, 488)},
    162: {19875: (264, 306), 19879: (245, 265), 19893: (245, 265),
          19897: (291, 313), 19898: (277, 314), 19899: (267, 311),
          19900: (281, 315), 19901: (264, 289), 19902: (291, 312),
          19903: (264, 289), 19904: (264, 306), 19905: (284, 311),
          19929: (290, 314), 19930: (292, 313), 20076: (286, 311)},
    163: {19866: (287, 306), 19867: (291, 311), 19868: (264, 286),
          19869: (286, 300), 19870: (284, 305), 19871: (279, 299),
          19872: (264, 306), 19873: (264, 306), 19874: (291, 311),
          19877: (245, 265), 19880: (291, 311), 19881: (264, 288),
          19883: (245, 265), 19924: (283, 300), 19925: (258, 295),
          19926: (270, 291), 19927: (280, 310)},
    164: {19884: (237, 258), 19885: (237, 280), 19886: (237, 280),
          19887: (237, 260), 19888: (264, 285), 19889: (237, 260),
          19890: (245, 264), 19892: (245, 264), 19896: (264, 288),
          19932: (297, 314), 19933: (267, 304), 19934: (267, 286),
          19935: (267, 284), 19936: (267, 289), 20075: (240, 266)},
    165: {19906: (291, 309), 19907: (264, 306), 19908: (264, 306),
          19909: (291, 311), 19910: (264, 286), 19911: (291, 311),
          19913: (245, 265), 19914: (245, 265), 19916: (264, 289),
          19917: (293, 310), 19918: (262, 307), 19919: (261, 282),
          19920: (273, 292), 19921: (268, 287), 19922: (241, 290), 19923: (270, 291)},
    166: {19931: (279, 310)},
    167: {20064: (125, 159), 20118: (139, 157), 20119: (142, 154), 20120: (142, 154)},
    319: {
        67: (-109, -67), 69: (-89, -52), 71: (-105, -74), 72: (-96, -37),
        74: (-31, 25), 75: (-69, -22), 76: (67, 93), 77: (74, 107), 81: (116, 146),
        13614: (-4, 42), 13616: (-9, 15), 13617: (-94, -31), 13618: (-77, -33),
        13619: (-45, -32), 13621: (-54, -31), 13625: (-33, -11), 13626: (-70, -45),
        13628: (75, 95), 13629: (75, 101), 13630: (103, 120), 13725: (2, 25),
        13726: (-94, -64), 13729: (62, 83), 13731: (-93, -75), 13734: (-10, 21),
        13735: (-42, 0), 19519: (-113, -72), 19584: (-94, -64), 19585: (-77, -48),
        19586: (37, 50), 19587: (-54, -43), 19588: (-83, -52), 19589: (-54, -28),
        20087: (7, 34), 20088: (18, 33),
    },
    320: {49: (135, 152), 81: (116, 150), 13627: (131, 156)},
    321: {47: (105, 124), 55: (108, 124), 56: (108, 122), 57: (108, 124),
          76: (67, 93), 77: (74, 107), 87: (86, 121), 13610: (99, 123),
          13613: (108, 124), 13729: (62, 83), 20086: (100, 126)},
}

# C'Thun's stomach is assigned to UiMap 319, but an unrelated passage crosses
# its XY footprint over 100 yd above it. Render the stomach as a phase region.
STOMACH_GROUP = 20044
STOMACH_LEVELS = (-108, -87)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("area", choices=PLACEMENTS)
    parser.add_argument("probe", type=Path)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    map_id, wdt_id, expected = PLACEMENTS[args.area]
    probe = json.loads(args.probe.read_text(encoding="utf-8-sig"))[str(map_id)]
    data = json.loads((args.scratch / "native.json").read_bytes())
    models = {model["id"]: model for model in data["models"]}
    if (data["mapId"], data["wdtId"], probe["wdtId"]) != (map_id, wdt_id, wdt_id) or models.keys() != expected.keys():
        raise ValueError("Client map and WMO roots do not match the pinned probe")
    groups = {}
    for model_id, model in models.items():
        placement, = model["placements"]
        if placement["uniqueId"] != expected[model_id]:
            raise ValueError(f"Unexpected WMO placement for {model_id}")
        for group in model["groups"]:
            groups[group["groupId"]] = (model_id, group["index"], placement["uniqueId"])

    args.output.mkdir(parents=True, exist_ok=True)
    maps = []
    for floor in probe["floors"]:
        ui_map, bounds = floor["id"], floor["bounds"]
        if ui_map not in FLOORS:
            continue
        assigned = {row["group"]: row["placement"] for row in floor["groups"]}
        levels = {}
        for group_id, interval in FLOORS[ui_map].items():
            model_id, index, placement_id = groups[group_id]
            if assigned[group_id] not in (0, placement_id):
                raise ValueError(f"UiMap {ui_map} group {group_id} does not bind this WMO placement")
            levels.setdefault(model_id, {})[index] = interval
        stem = f"{args.area}-{ui_map}"
        faces = (face for model_id, intervals in levels.items()
                 for face in SCENES.room_faces(models[model_id], bounds, intervals))
        metrics = SCENES.bake_faces(faces, bounds, args.scratch / "mat",
                                    args.output / f"{stem}.json", args.output / f"{stem}.webp")
        print(stem, metrics, flush=True)
        maps.append(dict(mesh=stem, texture=stem, directory=SCENES.map_directory(data),
                         bounds=bounds, uiMapId=ui_map, instanceId=map_id))
    used = {group_id for entry in maps for group_id in FLOORS[entry["uiMapId"]]}
    if args.area == "aq-temple":
        model_id, index, placement_id = groups[STOMACH_GROUP]
        floor = next(floor for floor in probe["floors"] if floor["id"] == 319)
        binding = next(row for row in floor["groups"] if row["group"] == STOMACH_GROUP)
        if binding["placement"] not in (0, placement_id):
            raise ValueError("C'Thun's stomach group does not bind the native placement")
        model = models[model_id]
        placement, = model["placements"]
        group = next(group for group in model["groups"] if group["index"] == index)
        vertices = SCENES.WMO.native_vertices(group, placement)
        deck = vertices[(vertices[:, 2] >= STOMACH_LEVELS[0]) & (vertices[:, 2] <= STOMACH_LEVELS[1])]
        bounds = np.concatenate((deck[:, :2].min(0) - 4, deck[:, :2].max(0) + 4)).tolist()
        stem = "aq-temple-319-stomach"
        metrics = SCENES.bake_room(model, bounds, {index: STOMACH_LEVELS}, args.scratch / "mat",
                                   args.output / f"{stem}.json", args.output / f"{stem}.webp")
        print(stem, metrics, flush=True)
        maps.append(dict(mesh=stem, texture=stem, directory=SCENES.map_directory(data), bounds=bounds,
                         uiMapId=319, instanceId=531, encounters=[717], phaseRegion=True))
        used.add(STOMACH_GROUP)
    SCENES.write_json(args.output / "catalogue.json", dict(build=data["version"], maps=maps))
    SCENES.write_json(args.output / f"source-{args.area}.json", dict(
        product=data["product"], build=data["version"], buildKey=data["buildKey"], wdt=wdt_id,
        wmo=[dict(root=model["id"], placements=model["placements"], groups=[
            dict(index=g["index"], fileId=g["id"], groupId=g["groupId"], name=g.get("name"))
            for g in model["groups"] if g["groupId"] in used
        ]) for model in models.values()],
        alignment="client UiMapAssignment and native WMO deck elevations", textureSize=[2048, 2048],
    ))


if __name__ == "__main__":
    main()

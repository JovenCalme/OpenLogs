"""Pack legacy raid floors using native placement IDs and client UI map bounds."""

import argparse
import importlib.util
import json
from pathlib import Path


SPEC = importlib.util.spec_from_file_location(
    "native_scene_baker", Path(__file__).with_name("pack-classic-native-scenes.py")
)
BAKER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BAKER)

# Per-group vertical limits keep roofs and unrelated upper structures above the
# traversable deck out of the height sampler. Group IDs are the MOGP identifiers.
ROOM_CEILINGS = {
    "gruul": {21908: 16, 21910: 24, 21929: 23, 21911: 23},
    "magtheridon": {20481: 87, 20482: 80, 20483: 20, 20484: 21, 20485: 21, 20486: 18},
    "molten": {
        14763: -41, 14764: -60, 14765: -76, 14766: -90, 14767: -137, 14768: -139,
        14769: -176, 14770: -178, 14771: -177, 14772: -164, 14773: -112, 14775: -154,
    },
    "tempest-keep": {
        21359: 22, 21423: 70, 21361: 38, 21412: 70, 21414: 39, 22050: 70,
        22051: 39, 20854: 39, 20855: 39,
    },
    "serpentshrine": {
        20475: 27, 22299: 26, 22261: 27, 22291: 17, 22289: 19, 22288: 32,
        20480: 32, 20477: 47, 20476: 26, 20474: 22,
    },
    "black-temple": {
        21697: 145, 21700: 133, 21701: 156, 22070: 133, 22071: 148, 22072: 183,
        22073: 132, 22074: 105, 22075: 87, 22340: 136, 22341: 215, 22342: 212,
        22343: 285, 22344: 210, 22345: 297, 22346: 210, 22347: 327, 22348: 223,
        22351: 369, 22352: 296, 22353: 223, 22355: 141, 22360: 151, 22363: -35,
        22364: -34, 22365: 16, 22366: -137, 22367: -121, 22368: 40, 22369: 21,
        22426: 214, 22427: 155, 22428: 176, 22429: 122, 22442: 185, 22478: 221,
        22496: 146, 22499: 145, 22500: 69,
    },
}

TERRAIN_FLOORS = {"aq-ruins": 247, "hyjal-past": 329, "ruby-sanctum": 200, "black-temple": 339}


def floor_assignments(path, instance_id):
    floors = {}
    for row in json.loads(path.read_bytes()):
        if row["MapID"] == instance_id:
            floors.setdefault(row["UiMapID"], []).append(row)
    return floors


def stage_bounds(rows):
    north, west, _, north_max, west_max, _ = next(
        row["Region"] for row in rows if row["OrderIndex"] == 0
    )
    return -west_max, north, -west, north_max


def room_geometry(data, bounds, rows, ceilings, floor):
    available = {}
    for model in data["models"]:
        for placement in model["placements"]:
            for group in model["groups"]:
                if group["groupId"] in ceilings:
                    available[(placement["uniqueId"], group["groupId"])] = (model, placement, group)
    grouped = {}
    used = []
    for row in rows:
        group_id = row["WMOGroupID"]
        if group_id not in ceilings:
            continue
        placement_id = row["WMODoodadPlacementID"]
        matches = [(key, value) for key, value in available.items()
                   if key[1] == group_id and (placement_id == 0 or key[0] == placement_id)]
        if len(matches) != 1:
            raise ValueError(f"Group {group_id} on placement {placement_id} matched {len(matches)} WMOs")
        (uid, _), (model, placement, group) = matches[0]
        _, _, levels = grouped.setdefault(uid, (model, placement, {}))
        levels[group["index"]] = (180, 229) if floor == 343 and group_id == 21697 else (-10000, ceilings[group_id])
        used.append({"placement": uid, "groupId": group_id, "fileId": group["id"]})
    faces = (face for model, placement, levels in grouped.values()
             for face in BAKER.room_faces(model, bounds, levels, placement))
    return faces, used


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("area", choices=sorted(set(ROOM_CEILINGS) | set(TERRAIN_FLOORS)))
    cli.add_argument("scratch", type=Path)
    cli.add_argument("assignments", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    data = json.loads((args.scratch / "native.json").read_bytes())
    assigned = floor_assignments(args.assignments, data["mapId"])
    floors = sorted(assigned) if args.area in ROOM_CEILINGS else [TERRAIN_FLOORS[args.area]]
    args.output.mkdir(parents=True, exist_ok=True)
    maps = []
    groups_by_floor = {}
    for floor in floors:
        rows = assigned[floor]
        bounds = stage_bounds(rows)
        stem = f"{args.area}-{floor}"
        mesh_path = args.output / f"{stem}.json"
        texture_path = args.output / f"{stem}.webp"
        if TERRAIN_FLOORS.get(args.area) == floor:
            stride = 4 if args.area in ("aq-ruins", "hyjal-past") else 2
            mesh, texture = BAKER.ground_layer(data, bounds, args.scratch / "mat", stride=stride)
            if not mesh["floorIndices"]:
                raise ValueError(f"No native ground in floor {floor}")
            BAKER.write_json(mesh_path, mesh)
            texture.save(texture_path, "WEBP", quality=89, method=4)
            stats = {"floorTriangles": len(mesh["floorIndices"]) // 3}
        else:
            faces, used = room_geometry(data, bounds, rows, ROOM_CEILINGS[args.area], floor)
            groups_by_floor[floor] = used
            stats = BAKER.bake_faces(faces, bounds, args.scratch / "mat", mesh_path, texture_path)
        maps.append(dict(mesh=stem, texture=stem, directory=BAKER.map_directory(data),
                         bounds=bounds, uiMapId=floor, instanceId=data["mapId"]))
        print(stem, stats, flush=True)
    BAKER.write_json(args.output / "catalogue.json", {"build": data["version"], "maps": maps})
    BAKER.write_json(args.output / f"source-{args.area}.json", {
        "product": data["product"], "build": data["version"], "buildKey": data["buildKey"],
        "wdt": data["wdtId"], "mapId": data["mapId"], "textureSize": [2048, 2048],
        "groupsByFloor": groups_by_floor, "alignment": "client UiMapAssignment bounds",
        "terrain": [{key: item[key] for key in ("x", "y", "rootId", "textureId")} for item in data["entries"]],
    })


if __name__ == "__main__":
    main()

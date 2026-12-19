"""Bake Firelands' native terrain and Sulfuron Keep from a pinned Classic client."""

import argparse
import importlib.util
import json
from pathlib import Path


MODULE = importlib.util.spec_from_file_location(
    "classic_scenes", Path(__file__).with_name("pack-classic-native-scenes.py")
)
SCENES = importlib.util.module_from_spec(MODULE)
MODULE.loader.exec_module(SCENES)

# Cull the keep's vaulted ceilings and the hidden WMO surfaces above the
# authentic encounter decks. Include the original Ragnaros platform phase.
KEEP = {
    31207: (51, 94), 31208: (48, 76), 31261: (70, 94), 31268: (80, 103),
    31315: (78, 103), 31250: (51, 88), 31329: (70, 77), 31342: (48, 61),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("probe", type=Path)
    parser.add_argument("scratch", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = json.loads((args.scratch / "native.json").read_bytes())
    probe = json.loads(args.probe.read_text(encoding="utf-8-sig"))["720"]
    if (data["product"], data["mapId"], data["wdtId"], probe["wdtId"]) != ("wow_classic", 720, 816444, 816444):
        raise ValueError("The Firelands export must use the Pandaria client and native WDT 816444")

    args.output.mkdir(parents=True, exist_ok=True)
    material_dir = args.scratch / "mat"
    models = {model["id"]: model for model in data["models"]}
    groups = {}
    for model_id, model in models.items():
        placement, = model["placements"]
        for group in model["groups"]:
            groups[group["groupId"]] = (model_id, group["index"], placement["uniqueId"])

    maps = []
    for floor in probe["floors"]:
        ui_map, bounds = floor["id"], floor["bounds"]
        stem = f"firelands-{ui_map}"
        mesh_path, texture_path = args.output / f"{stem}.json", args.output / f"{stem}.webp"
        entry = dict(mesh=stem, texture=stem, directory=SCENES.map_directory(data), bounds=bounds,
                     uiMapId=ui_map, instanceId=720)
        if ui_map == 369:
            levels = {}
            for binding in floor["groups"]:
                group_id = binding["group"]
                model_id, index, placement_id = groups[group_id]
                if binding["placement"] != placement_id:
                    raise ValueError(f"WMO group {group_id} does not match the Firelands placement")
                levels.setdefault(model_id, {})[index] = KEEP[group_id]
            faces = (face for model_id, ranges in levels.items()
                     for face in SCENES.room_faces(models[model_id], bounds, ranges))
            metrics = SCENES.bake_faces(faces, bounds, material_dir, mesh_path, texture_path)
        else:
            mesh, texture = SCENES.ground_layer(data, bounds, material_dir, stride=2)
            SCENES.write_json(mesh_path, mesh)
            texture.save(texture_path, "WEBP", quality=89, method=4)
            entry["minGroundZ"] = -200
            metrics = dict(vertices=len(mesh["positions"]) // 3, floorTriangles=len(mesh["floorIndices"]) // 3)
        print(stem, metrics, flush=True)
        maps.append(entry)

    SCENES.write_json(args.output / "catalogue.json", dict(build=data["version"], maps=maps))
    SCENES.write_json(args.output / "source-firelands.json", dict(
        product=data["product"], build=data["version"], buildKey=data["buildKey"], wdt=data["wdtId"],
        terrain=[{k: t[k] for k in ("x", "y", "rootId", "textureId")} for t in data["entries"]],
        wmo=[dict(root=model["id"], placements=model["placements"], groups=[
            dict(index=g["index"], fileId=g["id"], groupId=g["groupId"], name=g.get("name"))
            for g in model["groups"] if g["groupId"] in KEEP
        ]) for model in models.values() if any(g["groupId"] in KEEP for g in model["groups"])],
        alignment="client UiMapAssignment and native WMO deck elevations", terrainStride=2,
        textureSize=[2048, 2048],
    ))


if __name__ == "__main__":
    main()

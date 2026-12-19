"""Pack native per-client boss models and client Journal portraits for replay."""

import argparse
import importlib.util
import json
from pathlib import Path
import re

import numpy as np
from PIL import Image

EFFECT_MATERIAL = re.compile(r"(?:t_vfx|lightning|flare|smoke|watersplash|orbreflect)", re.IGNORECASE)


def shared_packer():
    path = Path(__file__).with_name("pack-replay-player-models.py")
    spec = importlib.util.spec_from_file_location("replay_model_pack", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def render_model_portrait(mesh_path, texture_path, output):
    """Render a thumbnail from the client mesh and texture where the journal has no portrait."""
    mesh = json.loads(mesh_path.read_bytes())
    vertices = np.asarray(mesh["positions"]).reshape(-1, 3)
    uv = np.asarray(mesh["uvs"]).reshape(-1, 2)
    triangles = np.asarray(mesh["indices"]).reshape(-1, 3)
    with Image.open(texture_path) as texture:
        atlas = np.asarray(texture.convert("RGB"))

    # Three-quarter view with a small tilt to show the top of vehicle models.
    view = np.array([0.91, 0.38, 0.18])
    view /= np.linalg.norm(view)
    right = np.cross([0, 0, 1], view)
    right /= np.linalg.norm(right)
    up = np.cross(view, right)
    projected = vertices @ np.stack((right, -up, view)).T
    low, high = projected[:, :2].min(axis=0), projected[:, :2].max(axis=0)
    edge = 160
    screen = (projected[:, :2] - (low + high) / 2) * ((edge - 16) / max(high - low)) + edge / 2
    y, x = np.ogrid[:edge, :edge]
    backdrop = np.clip(1 - ((x / edge - 0.5) ** 2 + (y / edge - 0.46) ** 2) * 3, 0, 1)
    color = (np.array([14, 17, 23]) + backdrop[..., None] * [28, 31, 34]).astype(np.uint8)
    depth = np.full((edge, edge), -np.inf)
    light = np.array([-.55, -.64, .54])
    atlas_height, atlas_width, _ = atlas.shape
    for indices in triangles:
        a, b, c = screen[indices]
        ab, ac = b - a, c - a
        determinant = ab[0] * ac[1] - ab[1] * ac[0]
        if abs(determinant) < 1e-6:
            continue
        left, top = np.maximum(np.ceil(screen[indices].min(axis=0)).astype(int), 0)
        right_edge, bottom = np.minimum(np.floor(screen[indices].max(axis=0)).astype(int), edge - 1)
        if left > right_edge or top > bottom:
            continue
        dx = np.arange(left, right_edge + 1)[None, :] - a[0]
        dy = np.arange(top, bottom + 1)[:, None] - a[1]
        u = (dx * ac[1] - dy * ac[0]) / determinant
        v = (dy * ab[0] - dx * ab[1]) / determinant
        za, zb, zc = projected[indices, 2]
        z = za + u * (zb - za) + v * (zc - za)
        old = depth[top:bottom + 1, left:right_edge + 1]
        visible = (u >= 0) & (v >= 0) & (u + v <= 1) & (z > old)
        if not np.any(visible):
            continue
        ta, tb, tc = uv[indices]
        sample = ta + u[visible, None] * (tb - ta) + v[visible, None] * (tc - ta)
        tx = np.clip((sample[:, 0] * atlas_width).astype(int), 0, atlas_width - 1)
        ty = np.clip((sample[:, 1] * atlas_height).astype(int), 0, atlas_height - 1)
        pa, pb, pc = projected[indices]
        normal = np.cross(pb - pa, pc - pa)
        if normal[2] < 0:
            normal = -normal
        brightness = 0.82 + 0.42 * max(0, normal @ light / np.linalg.norm(normal))
        color[top:bottom + 1, left:right_edge + 1][visible] = np.clip(atlas[ty, tx] * brightness, 0, 255)
        old[visible] = z[visible]
    covered = np.isfinite(depth)
    if not np.any(covered):
        raise ValueError(f"{mesh_path} has no visible portrait geometry")
    # Dark native materials still need to read against the thumbnail background.
    peak = np.percentile(color[covered].max(axis=1), 90)
    if 0 < peak < 96:
        color[covered] = np.clip(color[covered] * min(1.6, 96 / peak), 0, 255)
    Image.fromarray(color).save(output, "WEBP", quality=88)


def fill_model_portraits(catalogue, dest, refresh=False):
    count = 0
    for entries in catalogue["encounters"].values():
        for entry in entries:
            if "mesh" not in entry or "texture" not in entry:
                continue
            stem = f"model-portrait-{entry['displayId']}"
            if entry.get("portrait") not in (None, stem):
                continue
            output = dest / f"{stem}.webp"
            if refresh or not output.is_file():
                render_model_portrait(dest / f"{entry['mesh']}.json", dest / f"{entry['texture']}.webp", output)
            entry["portrait"] = stem
            count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=["titan", "pandaria"])
    parser.add_argument("--portraits-only", action="store_true", help="Regenerate model portraits from already packed assets")
    args = parser.parse_args()
    game = args.game
    source = json.loads(Path(f"ui/public/game-data/classic-clients/{game}.json").read_bytes())
    vehicle_file = Path("ui/public/game-data/classic-clients/titan-ulduar-vehicles.json")
    vehicle_source = json.loads(vehicle_file.read_bytes()) if game == "titan" and vehicle_file.is_file() else None
    if vehicle_source and vehicle_source["build"] != source["build"]:
        raise ValueError("Vehicle catalogue and boss catalogue builds differ")
    base = Path(f"target/classic-raid-models/{game}/{source['build']}")
    dest = Path(f"ui/public/replay3d-classic-clients/{game}/bosses")
    dest.mkdir(parents=True, exist_ok=True)
    catalogue_file = dest / "catalogue.json"
    if args.portraits_only:
        catalogue = json.loads(catalogue_file.read_bytes())
        if catalogue["build"] != source["build"]:
            raise ValueError("Packed model and raid catalogue builds differ")
        count = fill_model_portraits(catalogue, dest, refresh=True)
        catalogue_file.write_text(json.dumps(catalogue, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{game}: filled {count} portraits from client models")
        return
    shared = shared_packer()
    encounters = {}
    vehicles = {}
    assets = {}
    targets = [(id, [npc for npc in encounter["npcs"] if npc["role"] == "boss"])
               for id, encounter in source["encounters"].items()]
    if vehicle_source:
        targets.append((None, vehicle_source["vehicles"]))
    for encounter_id, npcs in targets:
        for npc in npcs:
            display = npc.get("displayId")
            model_file = npc.get("modelFileId")
            if not display or not model_file:
                continue
            if display not in assets:
                directory = base / str(display)
                obj = directory / "boss.obj"
                image = directory / "portrait.png"
                entry = {"displayId": display, "modelFileId": model_file, "directory": f"replay3d-classic-clients/{game}/bosses"}
                key = f"boss-{display}"
                if obj.is_file():
                    try:
                        original = shared.diffuse_materials(obj)
                        solid = {name: texture for name, texture in original.items() if not EFFECT_MATERIAL.search(name)}
                        # The mesh renderer shades diffuse faces. Additive spell billboards
                        # from the same M2 would show up as opaque black polygons.
                        points, _, faces = shared.geometry(obj, solid)
                        if not faces:
                            solid = original
                            points, _, faces = shared.geometry(obj, solid)
                        if not faces:
                            raise ValueError("No textured model surfaces")
                        elevations = [points[i][1] for face, _ in faces for i, _ in face]
                        height = max(elevations) - min(elevations)
                        if height <= 0:
                            raise ValueError("Model has no vertical extent")
                        stamp = directory / "diffuse-replay.txt"
                        if not (dest / f"{key}.webp").is_file() or not (dest / f"{key}.json").is_file() or (solid != original and not stamp.is_file()):
                            shared.pack(obj, dest, key, (model_file, npc["name"], None), materials=solid)
                            stamp.write_text("1")
                        entry.update(mesh=key, texture=key, size=round(height * (npc.get("scale") or 1), 3))
                        if encounter_id is None:
                            entry["modelGround"] = round(min(elevations), 4)
                        if (directory / "baked-body-id.txt").is_file():
                            entry["bodyTextureFileId"] = int((directory / "baked-body-id.txt").read_text())
                    except (ValueError, OSError, KeyError) as exc:
                        print(f"{game} display {display}: {exc}")
                if image.is_file():
                    output = dest / f"portrait-{display}.webp"
                    if not output.is_file():
                        with Image.open(image) as portrait:
                            portrait.thumbnail((256, 256), Image.Resampling.LANCZOS)
                            portrait.save(output, "WEBP", quality=88)
                    entry["portrait"] = f"portrait-{display}"
                assets[display] = entry if "mesh" in entry or "portrait" in entry else None
            entry = assets[display]
            if entry:
                model = dict(entry, name=npc["name"], npcId=npc.get("npcId"))
                if encounter_id is not None:
                    encounters.setdefault(encounter_id, []).append(model)
                else:
                    model.update(kind=npc["kind"], hostile=npc.get("hostile", False), parentNpcId=npc.get("parentNpcId"))
                    model["displayScale"] = npc.get("scale") or 1
                    if npc.get("attachmentOffset"):
                        model["attachmentOffset"] = npc["attachmentOffset"]
                    vehicles[npc["npcId"]] = model
    for vehicle in vehicles.values():
        parent = vehicles.get(vehicle.get("parentNpcId"))
        if parent and vehicle.get("attachmentOffset"):
            x, y, z = vehicle["attachmentOffset"]
            scale = parent["displayScale"]
            height = (z - parent["modelGround"]) * scale + vehicle["modelGround"] * vehicle["displayScale"]
            vehicle["attachmentOffset"] = [x * scale, y * scale, height]
    catalogue = {"build": source["build"], "encounters": encounters}
    if vehicle_source:
        catalogue["vehicleScene"] = {
            "encounterId": vehicle_source["encounterId"], "mapId": vehicle_source["mapId"],
            "units": vehicles, "hiddenNpcIds": vehicle_source["hiddenNpcIds"],
        }
    model_portraits = fill_model_portraits(catalogue, dest)
    catalogue_file.write_text(json.dumps(
        catalogue, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"{game}: {sum(bool(a and 'mesh' in a) for a in assets.values()) - len(vehicles)} boss models, "
          f"{len(vehicles)} vehicle models, {sum(bool(a and 'portrait' in a) for a in assets.values())} "
          f"client portraits and {model_portraits} model portraits for {len(encounters)} encounters")


if __name__ == "__main__":
    main()

"""Stitch raid floor art tiles from each Classic client's own CASC build."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import json
import math
import os
from pathlib import Path
import shutil
import subprocess

from PIL import Image

# Titan's single-floor legacy raids and the two Sunwell floors recorded in the
# supplied log still use the original 12 tiles instead of UiMapArt linkage.
TITAN_LEGACY_TILES = {
    232: ("moltencore", "moltencore1_"),
    233: ("zulgurub", "zulgurub"),
    247: ("ruinsofahnqiraj", "ruinsofahnqiraj"),
    248: ("onyxiaslair", "onyxiaslair1_"),
    330: ("gruulslair", "gruulslair1_"),
    331: ("magtheridonslair", "magtheridonslair1_"),
    333: ("zulaman", "zulaman"),
    334: ("tempestkeep", "tempestkeep1_"),
    335: ("sunwellplateau", "sunwellplateau"),
    336: ("sunwellplateau", "sunwellplateau1_"),
}


def lychee(*args):
    executable = shutil.which("lycheedev.cmd") or shutil.which("lycheedev")
    if executable is None:
        raise FileNotFoundError("Install lycheedev and add it to PATH")
    result = subprocess.run([executable, *args], capture_output=True, check=False)
    envelope = json.loads(result.stdout)
    if result.returncode or not envelope["ok"]:
        raise ValueError(envelope.get("error") or result.stderr.decode(errors="replace"))
    return envelope["data"]


def table(client, name, cache):
    output = cache / f"{name}.json"
    if output.is_file():
        return json.loads(output.read_bytes())
    data = lychee("data", "db2", *client, name, "--limit", "20000")
    if data["truncated"]:
        raise ValueError(f"Incomplete DB2 table {name}")
    output.write_text(json.dumps(data["rows"], ensure_ascii=False), encoding="utf-8")
    return data["rows"]


def world_bounds(assignment):
    min_x, min_y, _, max_x, max_y, _ = assignment["Region"]
    min_u, min_v = assignment["UiMin"]
    max_u, max_v = assignment["UiMax"]
    if not (max_u > min_u and max_v > min_v and max_x > min_x and max_y > min_y):
        return None
    span_x = (max_x - min_x) / (max_v - min_v)
    span_y = (max_y - min_y) / (max_u - min_u)
    right_x = max_x + min_v * span_x
    right_y = max_y + min_u * span_y
    return dict(minX=right_x - span_x, maxX=right_x, minY=right_y - span_y, maxY=right_y)


def floor_art(client, cache):
    links = {}
    for row in sorted(table(client, "UiMapXMapArt", cache), key=lambda row: (row["PhaseID"] != 0, row["ID"])):
        if row["UiMapArtID"] > 0:
            links.setdefault(row["UiMapID"], row["UiMapArtID"])
    styles = {row["ID"]: row["UiMapArtStyleID"] for row in table(client, "UiMapArt", cache)}
    layers = {
        row["UiMapArtStyleID"]: row
        for row in table(client, "UiMapArtStyleLayer", cache)
        if row["LayerIndex"] == 0
    }
    tiles = defaultdict(dict)
    for row in table(client, "UiMapArtTile", cache):
        if row["LayerIndex"] == 0 and row["FileDataID"]:
            tiles[row["UiMapArtID"]][(row["ColIndex"], row["RowIndex"])] = row["FileDataID"]
    return links, {art: layers.get(style) for art, style in styles.items()}, tiles


def tile_plan(layer, tiles):
    width, height = layer["LayerWidth"], layer["LayerHeight"]
    tile_w, tile_h = layer["TileWidth"], layer["TileHeight"]
    if min(width, height, tile_w, tile_h) <= 0:
        return None
    grid = {(x, y) for y in range(math.ceil(height / tile_h)) for x in range(math.ceil(width / tile_w))}
    return (width, height, tile_w, tile_h, {cell: tiles[cell] for cell in grid}) if grid <= tiles.keys() else None


def pack(game, product, dest, cache_root, only, match_build):
    client = ("--product", product, "--cdn=cn", "--locale", "zhCN")
    build = lychee("data", "build-info", *client)["version"]
    cache = cache_root / game / build
    cache.mkdir(parents=True, exist_ok=True)
    dest = dest / game
    dest.mkdir(parents=True, exist_ok=True)
    raid_ids = {row["ID"] for row in table(client, "Map", cache) if row["InstanceType"] == 2}
    ui_maps = {row["ID"]: row for row in table(client, "UiMap", cache)}
    assignments = {}
    for row in sorted(table(client, "UiMapAssignment", cache), key=lambda row: (row["OrderIndex"], row["ID"])):
        ui_map = row["UiMapID"]
        if row["MapID"] in raid_ids and (not only or ui_map in only):
            bounds = world_bounds(row)
            if bounds:
                assignments.setdefault(ui_map, (row["MapID"], bounds))
    links, layers, tiles = floor_art(client, cache)

    missing = {}
    floors = {}
    plans = {}
    floor_assets = {}
    for ui_map, (map_id, bounds) in sorted(assignments.items()):
        art = links.get(ui_map)
        layer = layers.get(art)
        if layer is None or not tiles[art]:
            missing[ui_map] = "No base-layer tiles"
            continue
        plan = tile_plan(layer, tiles[art])
        if plan is None:
            missing[ui_map] = "Incomplete base-layer tile grid"
            continue
        plans.setdefault(art, plan)
        floor_assets[ui_map] = art
        floors[ui_map] = dict(bounds, zone=map_id, floor=None, raid=True,
                              localImage=f"game-data/classic-clients/{game}/{art}.webp",
                              name=ui_maps.get(ui_map, {}).get("Name_lang", ""))

    if game == "titan":
        paths = {
            f"interface/worldmap/{folder}/{stem}{tile}.blp"
            for folder, stem in TITAN_LEGACY_TILES.values() for tile in range(1, 13)
        }
        listfile = Path(os.environ["LOCALAPPDATA"]) / "lycheedev/cache/listfile/community-listfile.csv"
        legacy_files = {}
        with listfile.open(encoding="utf-8") as source:
            for line in source:
                file_id, _, name = line.strip().lower().partition(";")
                if name in paths:
                    legacy_files[name] = int(file_id)
        for ui_map, (folder, stem) in TITAN_LEGACY_TILES.items():
            if ui_map not in missing:
                continue
            ids = [legacy_files.get(f"interface/worldmap/{folder}/{stem}{tile}.blp") for tile in range(1, 13)]
            if not all(ids):
                continue
            art = f"legacy-{ui_map}"
            map_id, bounds = assignments[ui_map]
            plans[art] = (1002, 668, 256, 256, {(i % 4, i // 4): file_id for i, file_id in enumerate(ids)})
            floor_assets[ui_map] = art
            floors[ui_map] = dict(bounds, zone=map_id, floor=None, raid=True,
                                  localImage=f"game-data/classic-clients/{game}/{art}.webp",
                                  name=ui_maps[ui_map]["Name_lang"], source="legacy-client-tiles")
            del missing[ui_map]

    if match_build:
        # A historical floor can omit tile links even though the assets are in
        # this build. Use a matching map solely to locate FileDataIDs. The map
        # assignment and all image bytes must still come from this client.
        peer_game = "pandaria" if game == "titan" else "titan"
        peer_cache = cache_root / peer_game / match_build
        if not all((peer_cache / f"{name}.json").is_file() for name in (
            "UiMap", "UiMapAssignment", "UiMapXMapArt", "UiMapArt", "UiMapArtStyleLayer", "UiMapArtTile",
        )):
            raise ValueError(f"Export the map tables for {peer_game} {match_build} first")
        peer_maps = {row["ID"]: row for row in table(client, "UiMap", peer_cache)}
        peer_assignments = {}
        for row in sorted(table(client, "UiMapAssignment", peer_cache), key=lambda row: (row["OrderIndex"], row["ID"])):
            peer_assignments.setdefault((row["UiMapID"], row["MapID"]), world_bounds(row))
        peer_links, peer_layers, peer_tiles = floor_art(client, peer_cache)
        for ui_map in list(missing):
            art = peer_links.get(ui_map)
            own_map, peer_map = ui_maps.get(ui_map), peer_maps.get(ui_map)
            if art is None or not peer_layers.get(art) or not own_map or not peer_map:
                continue
            map_id, bounds = assignments[ui_map]
            peer_bounds = peer_assignments.get((ui_map, map_id))
            if not peer_bounds or own_map["Name_lang"] != peer_map["Name_lang"] or not all(
                abs(value - peer_bounds[axis]) < 0.01 for axis, value in bounds.items()
            ):
                continue
            plan = tile_plan(peer_layers[art], peer_tiles[art])
            if plan is None:
                continue
            key = f"shared-{art}"
            plans.setdefault(key, plan)
            floor_assets[ui_map] = key
            floors[ui_map] = dict(bounds, zone=map_id, floor=None, raid=True,
                                  localImage=f"game-data/classic-clients/{game}/{key}.webp",
                                  name=own_map["Name_lang"], tileIndexMatch=match_build)
            del missing[ui_map]

    def extract(file_id):
        path = cache / f"{file_id}.png"
        if not path.is_file():
            try:
                lychee("asset", "export", *client, "--file-id", str(file_id), "--output", str(path))
            except (ValueError, OSError):
                return file_id, None
        return file_id, path

    pending = {tile for art, plan in plans.items() if not (dest / f"{art}.webp").is_file() for tile in plan[4].values()}
    with ThreadPoolExecutor(max_workers=8) as pool:
        paths = dict(pool.map(extract, sorted(pending)))
    failed = set()
    for art, (width, height, tw, th, art_tiles) in plans.items():
        output = dest / f"{art}.webp"
        if output.is_file():
            continue
        if any(paths[tile] is None for tile in art_tiles.values()):
            failed.add(art)
            continue
        with Image.new("RGBA", (width, height)) as sheet:
            for (col, row), tile in art_tiles.items():
                with Image.open(paths[tile]) as image:
                    sheet.paste(image.convert("RGBA"), (col * tw, row * th))
            sheet.save(output, "WEBP", quality=88, method=4)
    for ui_map in list(floors):
        if floor_assets[ui_map] in failed:
            missing[ui_map] = "One or more tiles could not be exported"
            del floors[ui_map]

    (dest / "map-art.json").write_text(
        json.dumps(dict(build=build, maps=floors, pins={}, missing=missing), ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"{game} {build}: {len(floors)} raid floors and {len(missing)} unavailable")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=["titan", "pandaria"])
    parser.add_argument("--only", nargs="+", type=int, help="Optional UI map IDs for a focused verification run")
    parser.add_argument("--output", default="ui/public/game-data/classic-clients", type=Path)
    parser.add_argument("--cache", default="target/classic-raid-floor-art", type=Path)
    parser.add_argument("--match-map-build", help="Use a pre-extracted matching floor ID and bounds to locate missing tile links")
    args = parser.parse_args()
    pack(args.game, {"titan": "titan", "pandaria": "classic"}[args.game], args.output.resolve(), args.cache.resolve(), args.only, args.match_map_build)


if __name__ == "__main__":
    main()

"""Bind verified Classic DB2 visual kits to replay events and sample native M2 emitters."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
import struct
import subprocess

from PIL import Image, ImageChops


# encounter, difficulty, replay spell, native spell, visual event, attachment, model,
# replay stage, anchor, particle motion. The explicit replay spell permits verified
# cast helpers to carry a native visual authored on their damage spell.
BINDINGS = {
    "titan": [
        (745, 244, 63474, 63474, 297719, 466236, 240866, "area", "ground", "forward"),
        (745, 244, 63476, 63476, 297722, 466238, 166297, "area", "ground", None),
        (746, 244, 64021, 64021, 302037, 368359, 166120, "cast", "caster", None),
        (746, 244, 64021, 64021, 302038, 466497, 240867, "launch", "caster", "forward"),
        (747, 244, 65121, 65121, 302399, 466577, 308401, "aura", "target", None),
        (747, 244, 64234, 64234, 305006, 466354, 308400, "aura", "target", None),
        (747, 244, 62834, 62834, 299888, 464227, 165777, "area", "ground", "radial"),
        (724, 244, 44799, 44799, 269766, 368448, 166215, "launch", "caster", "forward"),
        (725, 244, 45150, 45150, 270757, 434999, 166069, "launch", "caster", None),
        (726, 244, 45855, 45855, 264640, 435056, 166785, "launch", "caster", "radial"),
        (729, 244, 45909, 45909, 277272, 434118, 165531, "area", "ground", None),
        (1191, 244, 43140, 43140, 271234, 368088, 166176, "launch", "caster", "forward"),
    ],
    "pandaria": [
        (1595, 6, 143805, 142815, 443795, 23044, 876979, "area", "ground", None),
        (1595, 6, 142913, 142913, 443950, 21991, 852939, "area", "target", None),
        (1595, 6, 142928, 142928, 443871, 21950, 877042, "impact", "ground", "radial"),
        (1623, 5, 144758, 144758, 444889, 22543, 877042, "area", "ground", "radial"),
        (1623, 5, 144816, 144816, 444931, 22569, 877042, "area", "ground", "radial"),
        (1623, 5, 144969, 144969, 444982, 24055, 915528, "launch", "caster", "radial"),
        (1623, 5, 145033, 145033, 444993, 22625, 877042, "area", "ground", "radial"),
        (1623, 5, 147209, 147209, 445986, 23343, 580090, "area", "target", None),
        (1623, 5, 145065, 145065, 445006, 24078, 903334, "aura", "target", None),
        (1623, 5, 145171, 145171, 445006, 24078, 903334, "aura", "target", None),
    ],
}


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n", encoding="utf8")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def client_links(game, catalogue, bindings):
    tools = runpy.run_path(str(Path(__file__).with_name("extract-classic-raid-data.py")))
    source = catalogue["source"]
    args = ("data", "sql", "--product", tools["PRODUCTS"][game], "--locale", "zhCN", "--cdn=cn",
            "--build-key", source["buildKey"], "--cdn-key", source["cdnKey"])

    def by_id(table, field, ids):
        values = ",".join(map(str, sorted(ids)))
        return tools["lychee"](*args, f"SELECT * FROM {table} WHERE {field} IN ({values})")["rows"]

    links = by_id("spellxspellvisual", "spellid", {row[3] for row in bindings})
    events = {row["id"]: row for row in by_id("spellvisualevent", "id", {row[4] for row in bindings})}
    attachments = {row["id"]: row for row in by_id("spellvisualkitmodelattach", "id", {row[5] for row in bindings})}
    names = {row["id"]: row for row in by_id("spellvisualeffectname", "id",
             {row["spellvisualeffectnameid"] for row in attachments.values()})}
    for row in bindings:
        _, difficulty, _, spell, event_id, attachment_id, model, *_ = row
        event, attach = events[event_id], attachments[attachment_id]
        name = names[attach["spellvisualeffectnameid"]]
        compatible = [link for link in links if link["spellid"] == spell
                      and link["spellvisualid"] == event["spellvisualid"]
                      and link["difficultyid"] in (difficulty, 0)]
        if not compatible or event["spellvisualkitid"] != attach["parentspellvisualkitid"] or name["modelfiledataid"] != model:
            raise ValueError(f"Invalid {game} visual linkage for spell {spell}, model {model}")
        yield row, max(compatible, key=lambda link: link["difficultyid"]), event, attach, name


def native_emitters(data):
    start = data.find(b"MD20")
    if start < 0:
        raise ValueError("Missing M2 header")
    count, offset = struct.unpack_from("<II", data, start + 0x128)
    if count > 128 or start + offset + count * 492 > len(data):
        raise ValueError("Unsupported M2 particle layout")
    for index in range(count):
        at = start + offset + index * 492
        marker, _, x, y, z, _, texture = struct.unpack_from("<IIfffHH", data, at)
        blend, source = struct.unpack_from("<BB", data, at + 40)
        rows, cols = struct.unpack_from("<HH", data, at + 48)
        if marker != 0xffffffff or not (1 <= rows <= 32 and 1 <= cols <= 32 and source <= 4):
            raise ValueError("Invalid M2 particle record")

        def values_at(position, form="f", lifetime=False):
            n, p = struct.unpack_from("<II", data, at + position)
            if not n:
                return ()
            if not lifetime:
                n, p = struct.unpack_from("<II", data, start + p)
            if n > 256:
                raise ValueError("Unsupported M2 track")
            return tuple(row[0] if len(row) == 1 else row for row in
                         struct.iter_unpack("<" + form, data[start + p:start + p + n * struct.calcsize("<" + form)]))

        tracks = {name: values_at(position + 12) for name, position in
                  dict(speed=52, speedVariation=72, polar=92, azimuth=112, gravity=132,
                       lifespan=152, rate=176, width=200, length=220).items()}
        size = max((max(row) for row in values_at(300, "ff", lifetime=True)), default=0.5) * 0.6
        colors = values_at(268, "fff", lifetime=True)
        tint = colors[min(len(colors) - 1, 1)] if colors else (255, 255, 255)
        values = {name: next(iter(values), 0) for name, values in tracks.items()}
        rate = max(tracks["rate"], default=0)
        if size <= 0.04 or rate <= 0 or values["lifespan"] <= 0 or not all(math.isfinite(v) for v in values.values()):
            continue
        lifespan = round(values.pop("lifespan") * 1000)
        values["rate"] = rate
        yield index, texture, rows, cols, tint, {
            **{name: round(value, 5) for name, value in values.items()},
            "position": [x, y, z], "particleSize": round(size, 5), "blend": blend, "lifespanMs": lifespan,
        }


def sprite(source, destination, rows, cols, tint, blend):
    with Image.open(source) as original:
        image = original.convert("RGBA")
    if rows > 1 or cols > 1:
        w, h = image.width // cols, image.height // rows
        if not w or not h:
            return False
        frames = [image.crop((x*w, y*h, (x+1)*w, (y+1)*h)) for x in range(cols) for y in range(rows)]
        image = max(frames, key=lambda frame: sum(ImageChops.multiply(frame.convert("L"),
                    frame.getchannel("A")).resize((8, 8)).getdata()))
    image.thumbnail((256, 256), Image.Resampling.LANCZOS)
    r, g, b, alpha = image.split()
    if alpha.getextrema()[0] == 255 and blend in (2, 3, 4, 5, 6, 7):
        alpha = ImageChops.lighter(ImageChops.lighter(r, g), b)
    if alpha.getextrema()[1] < 12:
        return False
    channels = [channel.point(lambda value: round(value * max(0, min(255, color)) / 255))
                for channel, color in zip((r, g, b), tint)]
    Image.merge("RGBA", (*channels, alpha)).save(destination, "WEBP", quality=90, method=5)
    return True


def mesh_sprite(raw, output, model):
    materials = {}
    for line in (raw / "visual.mtl").read_text().splitlines():
        field, _, value = line.partition(" ")
        if field == "newmtl":
            material = value
        elif field == "map_Kd" and (raw / value).is_file():
            materials[material] = raw / value
    tools = runpy.run_path(str(Path(__file__).with_name("pack-replay-player-models.py")))
    points, uv, faces = tools["geometry"](raw / "visual.obj", materials)
    if not faces:
        raise ValueError(f"No textured native geometry for {model}")
    textures = list(dict.fromkeys(texture for _, texture in faces))
    edge = 256
    atlas = Image.new("RGBA", (edge * len(textures), edge))
    for index, texture in enumerate(textures):
        with Image.open(texture) as image:
            atlas.paste(image.convert("RGBA").resize((edge, edge), Image.Resampling.LANCZOS), (index * edge, 0))
    positions, uvs, indices = [], [], []
    for face, texture in faces:
        for position, texcoord in face:
            x, y, z = points[position]
            u, v = uv[texcoord]
            positions.extend((x, -z, y))
            uvs.extend(((textures.index(texture) + min(1, max(0, u))) / len(textures), min(1, max(0, 1 - v))))
            indices.append(len(indices))
    stem = f"{model}-native-mesh"
    write(output / f"{stem}.json", {"positions": positions, "uvs": uvs, "indices": indices})
    atlas.save(output / f"{stem}.webp", "WEBP", quality=90, method=5)
    return stem, {"mesh": True, "textures": [{"file": p.name, "sha256": digest(p)} for p in textures]}


def pack(game, exports, output):
    catalogue = json.loads(Path(f"ui/public/game-data/classic-clients/{game}.json").read_bytes())
    bindings = BINDINGS[game]
    links = list(client_links(game, catalogue, bindings))
    models = sorted({row[6] for row in bindings})
    subprocess.run(["node", str(Path(__file__).with_name("export-classic-spell-visuals.cjs")),
                    game, str(exports), *map(str, models)], check=True)
    output = output / game
    output.mkdir(parents=True, exist_ok=True)
    write(output / "particle-quad.json", {"positions": [-.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5],
          "uvs": [0, 1, 1, 1, 1, 0, 0, 0], "indices": [0, 1, 2, 0, 2, 3]})
    manifest, provenance = [], []
    for binding, link, event, attach, name in links:
        encounter, difficulty, spell, source_spell, _, _, model, stage, anchor, motion = binding
        raw = exports / game / str(model)
        asset = json.loads((raw / "visual.json").read_bytes())
        if asset["build"] != catalogue["build"] or asset["game"] != game:
            raise ValueError(f"Wrong CASC asset for {game} model {model}")
        entries = []
        emitters = sorted(native_emitters((raw / "model.m2").read_bytes()),
                          key=lambda entry: entry[-1]["particleSize"], reverse=True)
        for layer, texture, rows, cols, tint, params in emitters:
            texture_ids = asset["textureIds"]
            texture_index = texture if texture < len(texture_ids) else texture & 31
            if texture_index >= len(texture_ids) or not texture_ids[texture_index]:
                continue
            texture_id = texture_ids[texture_index]
            source = raw.parent / f"texture-{texture_id}.png"
            stem = f"{model}-particle-{layer}"
            if not source.exists() or not sprite(source, output / f"{stem}.webp", rows, cols, tint, params["blend"]):
                continue
            record = {"game": game, "spellId": spell, "encounterId": encounter, "difficultyId": difficulty,
                      "stage": stage, "anchor": anchor, "mesh": "particle-quad", "texture": stem,
                      "scale": round(attach["scale"] * name["scale"], 5), "emitter": params}
            if anchor != "ground" and attach["attachmentid"] > 0:
                record["attachmentId"] = attach["attachmentid"]
            if motion:
                record["motion"] = motion
            if stage in ("launch", "impact") and len(asset["animations"]) == 1 and asset["animations"][0]["duration"] > 0:
                record["durationMs"] = min(6000, asset["animations"][0]["duration"])
            manifest.append(record)
            entries.append({"layer": layer, "textureFileDataId": texture_id, "sourceTextureSha256": digest(source)})
            if len(entries) == 2:
                break
        if not entries and asset["mesh"]:
            stem, evidence = mesh_sprite(raw, output, model)
            record = {"game": game, "spellId": spell, "encounterId": encounter, "difficultyId": difficulty,
                      "stage": stage, "anchor": anchor, "mesh": stem, "texture": stem,
                      "scale": round(attach["scale"] * name["scale"], 5)}
            if anchor != "ground" and attach["attachmentid"] > 0:
                record["attachmentId"] = attach["attachmentid"]
            manifest.append(record)
            entries.append(evidence)
        if not entries:
            raise ValueError(f"No visible native particle layers for {game} spell {spell}, model {model}")
        provenance.append({"encounterId": encounter, "spellId": spell, "nativeSpellId": source_spell,
                           "stage": stage, "anchor": anchor, "association": link, "event": event,
                           "attachment": attach, "effectName": name, "model": asset["name"],
                           "sourceM2Sha256": digest(raw / "model.m2"), "layers": entries})
    write(output / "manifest.json", manifest)
    write(output / "provenance.json", {"game": game, "build": catalogue["build"], "source": catalogue["source"],
          "sampling": "Native M2 colors, textures and emitter statistics. Static flipbook sample and up to two emitters per binding, or a static textured M2 mesh.",
          "entries": provenance})
    print(game, catalogue["build"], len(provenance), "bindings", len(manifest), "particle layers")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("game", choices=BINDINGS)
    parser.add_argument("--exports", type=Path, default=Path("target/classic-raid-vfx"))
    parser.add_argument("--output", type=Path, default=Path("ui/public/replay3d-boss-vfx"))
    args = parser.parse_args()
    pack(args.game, args.exports, args.output)

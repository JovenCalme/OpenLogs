"""After extract-local-icons.cjs, run python ui/scripts/pack-local-icons.py forever|retail."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import re

from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("game", choices=["forever", "retail"])
game = parser.parse_args().game
raw = Path("target/local-icons") / game
data = json.loads((raw / "index.json").read_bytes())
root = Path("ui/public/game-data")
manifest = json.loads((root / "manifest.json").read_bytes())
if game == "forever":
    root = root / game
    manifest = manifest[game]
if data["build"] != manifest["build"]:
    raise ValueError("Game data export does not match the extracted client")

directory = root / "icons"
directory.mkdir(exist_ok=True)
names = []
with (raw / "icons.rgba").open("rb") as pixels:
    for entry in data["entries"]:
        name, size = entry["name"], entry["size"]
        if not re.fullmatch(r"[a-z0-9_-]{1,128}", name):
            raise ValueError(name)
        icon = Image.frombytes("RGBA", (size, size), pixels.read(size * size * 4))
        icon.thumbnail((64, 64), Image.Resampling.LANCZOS)
        encoded = BytesIO()
        icon.save(encoded, "WEBP", quality=88, method=4)
        (directory / f"{name}.webp").write_bytes(encoded.getvalue())
        names.append(name)
    if pixels.read(1):
        raise ValueError("Unexpected trailing pixel data")
(directory / "index.json").write_text(json.dumps(
    {"build": data["build"], "names": sorted(names)}, separators=(",", ":")
), encoding="utf8")
print(game, data["build"], len(names), "WebP icons,", len(data["missing"]), "unavailable")

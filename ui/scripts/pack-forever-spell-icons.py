"""Export local spell icon textures by their Forever icon names, independently of Titan IDs."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import runpy

lychee = runpy.run_path(str(Path(__file__).with_name("extract-classic-raid-data.py")))["lychee"]
root = Path("ui/public/game-data")
build = lychee("data", "build-info", "--product", "forever")["version"]
if build != json.loads((root / "manifest.json").read_bytes())["forever"]["build"]:
    raise RuntimeError("Forever icon table and installed client builds differ")
directory = root / "forever" / "spell-icons"
directory.mkdir(exist_ok=True)
index = directory / "index.json"
reuse = index.exists() and json.loads(index.read_bytes()).get("build") == build
names = json.loads((root / "forever/spell-icons.json").read_bytes())["names"]


def export(name):
    if not re.fullmatch(r"[a-z0-9_-]+", name):
        return False
    output = directory / f"{name}.png"
    if not reuse or not output.exists():
        source = ("--file-id", name) if name.isdecimal() else ("--path", f"interface/icons/{name}.blp")
        try:
            lychee("asset", "export", "--product", "forever", *source, "--output", str(output))
        except RuntimeError:
            return False
    return output.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")


with ThreadPoolExecutor(max_workers=6) as pool:
    available = [name for name, ok in zip(names, pool.map(export, names)) if ok]
if not available:
    raise RuntimeError("No local spell icons exported")
index.write_text(json.dumps({"build": build, "names": available}), encoding="utf-8")
print(build, len(available), "of", len(names), "local Forever icons")

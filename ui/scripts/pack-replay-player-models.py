"""Pack textured WoW MCP OBJ exports into compact 3D replay assets."""
import argparse
import json
import math
from pathlib import Path

from PIL import Image


# Profile names describe the representative's silhouette, not the logged outfit.
PROFILES = {
    'human-caster': (1717164, 'Human mage', None),
    'orc-shaman': (1881902, 'Orc shaman', None),
    'night-elf-healer': (2266826, 'Night elf priestess', None),
    'night-elf-demon-hunter': (1248139, 'Night elf demon hunter', ('illidan2.png', 1248150)),
    'dwarf': (123708, 'Dwarf warrior', ('dwarfmalewarriorlightskin.png', 123710)),
    'dwarf-fighter': (5794850, 'Dwarf armored fighter', None),
    'tauren': (1261881, 'Tauren melee fighter', None),
    'undead': (2123312, 'Forsaken Dreadguard', None),
    'undead-caster': (2997555, 'Forsaken caster', None),
    'troll': (126249, 'Troll melee fighter', ('trollskinjunglebloodscalpmelee.png', 126257)),
    'troll-caster': (669393, 'Darkspear troll shadow hunter', ('voljin.png', 774738)),
    'blood-elf': (123081, 'Blood elf guard', None),
    'blood-elf-fighter': (6225127, 'Blood elf paladin', None),
    'blood-elf-rogue': (3049179, 'Blood elf rogue', None),
    'draenei-caster': (971357, 'Draenei priest', None),
    'goblin-fighter': (5764885, 'Goblin fighter', None),
    'dracthyr': (4498203, 'Dracthyr in dragon form', None),
    'gnome': (2448981, 'Gnome artificer', None),
    'worgen': (1817113, 'Worgen fighter', None),
    'vulpera': (1718527, 'Vulpera pirate', None),
}


def diffuse_materials(obj):
    materials = {}
    mtl = obj.with_suffix('.mtl')
    if not mtl.is_file():
        return materials
    for row in mtl.read_text().splitlines():
        if row.startswith('newmtl '):
            material = row[7:].strip()
        elif row.startswith('map_Kd '):
            name = row[7:].strip()
            if not any(part in name.lower() for part in ('reflect', 'eyeglow', 'eyes_lense', 'smoke', 'sigil', 'fire_2x2', 'skull')):
                texture = (obj.parent / name).resolve()
                if texture.is_file():
                    materials[material] = texture
    return materials


def geometry(obj, materials):
    positions, uvs, faces = [], [], []
    seen = set()
    material = None
    for row in obj.read_text().splitlines():
        parts = row.split()
        if not parts:
            continue
        if parts[0] == 'v':
            positions.append(tuple(map(float, parts[1:4])))
        elif parts[0] == 'vt':
            uvs.append(tuple(map(float, parts[1:3])))
        elif parts[0] == 'g':
            material = None
        elif parts[0] == 'usemtl':
            material = parts[1]
        elif parts[0] == 'f' and material in materials and len(parts) == 4:
            face = tuple(tuple(int(value) - 1 for value in vertex.split('/')[:2]) for vertex in parts[1:])
            key = tuple(sorted(tuple(round(v, 5) for v in positions[i]) for i, _ in face))
            if key not in seen:
                faces.append((face, materials[material]))
                seen.add(key)
    return positions, uvs, faces


def pack(obj, output, key, profile, materials=None):
    file_id, description, replacement_texture = profile
    metadata = json.loads(obj.with_suffix('.json').read_text())
    if metadata['fileDataID'] != file_id:
        raise ValueError(f'{key} resolved to the wrong FileDataID')
    materials = diffuse_materials(obj) if materials is None else materials
    if replacement_texture:
        materials[None] = (obj.parent / replacement_texture[0]).resolve()
    points, uv, faces = geometry(obj, materials)
    if not faces:
        raise ValueError(f'{key} contains no textured triangles')
    used_textures = list(dict.fromkeys(path for _, path in faces))
    cols = math.ceil(math.sqrt(len(used_textures)))
    rows = math.ceil(len(used_textures) / cols)
    tile, gutter = 256 if cols < 3 else 192, 2
    edge = tile - 2 * gutter
    atlas = Image.new('RGBA', (cols * tile, rows * tile))
    slots = {}
    for index, path in enumerate(used_textures):
        x, y = index % cols * tile, index // cols * tile
        with Image.open(path) as source:
            image = source.convert('RGBA').resize((edge, edge), Image.Resampling.LANCZOS)
        atlas.paste(image, (x + gutter, y + gutter))
        atlas.paste(image.crop((0, 0, 1, edge)).resize((gutter, edge)), (x, y + gutter))
        atlas.paste(image.crop((edge - 1, 0, edge, edge)).resize((gutter, edge)), (x + tile - gutter, y + gutter))
        atlas.paste(atlas.crop((x, y + gutter, x + tile, y + gutter + 1)).resize((tile, gutter)), (x, y))
        atlas.paste(atlas.crop((x, y + tile - gutter - 1, x + tile, y + tile - gutter)).resize((tile, gutter)), (x, y + tile - gutter))
        slots[path] = x, y
    elevations = [points[i][1] for face, _ in faces for i, _ in face]
    low, height = min(elevations), max(elevations) - min(elevations)
    positions, uvs, indices, vertices = [], [], [], {}
    for face, texture in faces:
        column, row = slots[texture]
        triangle = []
        for i, j in face:
            x, y, z = points[i]
            u, v = uv[j]
            u, v = max(0, min(1, u)), max(0, min(1, 1 - v))
            vertex = (*[round(value, 4) for value in (x / height, -z / height, (y - low) / height)],
                      round((column + gutter + u * edge) / atlas.width, 5),
                      round((row + gutter + v * edge) / atlas.height, 5))
            if vertex not in vertices:
                vertices[vertex] = len(vertices)
                positions.extend(vertex[:3])
                uvs.extend(vertex[3:])
            triangle.append(vertices[vertex])
        if len(set(triangle)) == 3:
            indices.extend(triangle)
    if not (3 <= len(vertices) <= 180_000 and indices and all(math.isfinite(n) for n in positions)):
        raise ValueError(f'{key} produced malformed geometry')
    files = [f'{key}.json', f'{key}.webp']
    (output / files[0]).write_text(json.dumps(dict(positions=positions, indices=indices, uvs=uvs), separators=(',', ':')))
    atlas.save(output / files[1], 'WEBP', quality=86, method=5)
    texture_ids = {((obj.parent / texture['fileNameExternal']).resolve()): texture['fileDataID']
                   for texture in metadata['textures'] if 'fileDataID' in texture and 'fileNameExternal' in texture}
    if replacement_texture:
        texture_ids[materials[None]] = replacement_texture[1]
    return dict(description=description, files=files, modelFileDataId=file_id, path=metadata['fileName'],
                textureFileDataIds=[texture_ids[texture] for texture in used_textures], vertices=len(vertices),
                triangles=len(indices) // 3, textureSize=atlas.size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('exports', type=Path, help='WoW MCP OBJ exports in profile-named subdirectories')
    parser.add_argument('output', type=Path, help='Directory containing player-assets.json')
    args = parser.parse_args()
    manifest_path = args.output / 'player-assets.json'
    manifest = json.loads(manifest_path.read_text())
    manifest['purpose'] = ('Replay representatives selected by class and racial ability evidence. '
                           'The combat log does not identify the original character appearance or outfit.')
    for key, profile in PROFILES.items():
        (obj,) = (args.exports / key).rglob('*.obj')
        manifest['profiles'][key] = pack(obj, args.output, key, profile)
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')

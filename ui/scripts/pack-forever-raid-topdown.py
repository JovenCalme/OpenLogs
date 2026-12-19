"""Attach calibrated north-up textures to the Infinite Realm raid replay catalogue."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image


ADT_SIZE = 1600 / 3
BARROW_ROOMS = {
    'barrow-deeps-spider-cave': 3489,
    'barrow-deeps-amethrax': 3484,
    'barrow-deeps-moonwell-arena': 3483,
}
HYJAL_TILES = {'hyjal-summit': 'main', 'hyjal-summit-verdant': 'verdant'}
EXPANDED_BARROW_ATLASES = {
    'barrow-deeps': ('barrow-deeps-shaman-top-down', 3486),
}


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def write(path, data):
    path.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')


def orthographic_bounds(mesh):
    """Recover atlas edges from the baked vertices and their six-digit UVs."""
    xy = np.array(mesh['positions']).reshape(-1, 3)[:, :2]
    design = np.column_stack((xy, np.ones(len(xy))))
    uv = np.array(mesh['uvs']).reshape(-1, 2)
    fit = np.linalg.lstsq(design, uv, rcond=None)[0]
    if np.max(np.abs(design @ fit - uv)) > 4e-6:
        raise ValueError('UVs are not a global geographic projection')
    if fit[0, 0] <= 0 or fit[1, 1] >= 0 or abs(fit[0, 1]) > 1e-8 or abs(fit[1, 0]) > 1e-8:
        raise ValueError('Projection requires increasing east U and decreasing north V')
    u, v = fit[0, 0], fit[1, 1]
    x, y = fit[2]
    bounds = [-x / u, (1 - y) / v, (1 - x) / u, -y / v]
    return [round(float(value), 3) for value in bounds]


def stitch_hyjal(key, entry, source, assets):
    data = read(assets / f'{key}-provenance.json')
    assert data['mapId'] == entry['instanceId'] == 2981 and data['gameBuild'] == '1.60.1.71346'
    tiles = data['tiles']
    min_a = min(tile['a'] for tile in tiles)
    min_b = min(tile['b'] for tile in tiles)
    max_a = max(tile['a'] for tile in tiles)
    max_b = max(tile['b'] for tile in tiles)
    width, height = max_a - min_a + 1, max_b - min_b + 1
    size = 512
    atlas = Image.new('RGB', (width * size, height * size), (47, 45, 42))
    for tile in tiles:
        a, b = tile['a'], tile['b']
        with Image.open(source / HYJAL_TILES[key] / f'{a}_{b}.png') as image:
            assert image.size == (tile['sourceWidth'], tile['sourceHeight'])
            atlas.paste(image.convert('RGB').resize((size, size), Image.Resampling.LANCZOS),
                        ((a - min_a) * size, (b - min_b) * size))
    stem = f'{key}-top-down'
    texture = assets / f'{stem}.webp'
    atlas.save(texture, 'WEBP', quality=89, method=4)
    bounds = [(min_a - 32) * ADT_SIZE, (31 - max_b) * ADT_SIZE,
              (max_a - 31) * ADT_SIZE, (32 - min_b) * ADT_SIZE]
    entry.update(topDown=stem, topDownBounds=[round(v, 3) for v in bounds])
    write(assets / f'{stem}-provenance.json', {
        'product': 'wowf', 'locale': 'zhCN', 'build': data['gameBuild'], 'area': data['name'],
        'mapId': 2981, 'wdtFileDataId': data['wdtFileDataId'], 'bounds': entry['topDownBounds'],
        'projection': 'East increases to the right, north increases towards the top.',
        'source': 'Existing installed-client CASC WDT mapTexture exports, reassembled by native ADT location.',
        'textureSize': list(atlas.size), 'sourceTileCount': len(tiles),
        'sourceTileFileDataIds': [tile['mapTexture'] for tile in tiles],
        'textureSha256': hashlib.sha256(texture.read_bytes()).hexdigest(),
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path)
    parser.add_argument('hyjal_tiles', type=Path)
    args = parser.parse_args()
    assets = args.assets
    manifest = assets / 'raid-scene-maps.json'
    data = read(manifest)
    maps = {entry['mesh']: entry for entry in data['maps']}
    for key, encounter in BARROW_ROOMS.items():
        provenance = read(assets / f'{key}-provenance.json')
        assert provenance['raidMapId'] == 3052 and provenance['encounterId'] == encounter
        maps[key] = {
            'instanceId': 3052,
            'encounters': [encounter],
            'mesh': key,
            'texture': key,
            'directory': 'replay3d-forever-raids',
            'bounds': provenance['bounds'],
        }
    for key, entry in maps.items():
        if key in HYJAL_TILES:
            stitch_hyjal(key, entry, args.hyjal_tiles, assets)
        elif key in EXPANDED_BARROW_ATLASES:
            stem, encounter = EXPANDED_BARROW_ATLASES[key]
            provenance = read(assets / f'{stem}-provenance.json')
            assert provenance['raidMapId'] == entry['instanceId'] == 3052 and provenance['encounterId'] == encounter
            entry.update(topDown=stem, topDownBounds=provenance['bounds'])
        else:
            entry['topDown'] = entry['texture']
            entry['topDownBounds'] = orthographic_bounds(read(assets / f'{entry["mesh"]}.json'))
    data['maps'] = list(maps.values())
    write(manifest, data)


if __name__ == '__main__':
    main()

"""Bake the three Hyjal interiors from the zhCN Forever 1.60.1.71427 client.

Supply the same decoded <WMO>.json and mat/<FileDataID>.png inputs as
pack-wmo-boss-rooms.py plus the decompressed sinkhole group 7436955.wmo.
Then run merge-replay3d-catalogue.mjs to refresh the bundled catalogue.
"""
import argparse
import json
from pathlib import Path
import runpy
import struct

import numpy as np
from PIL import Image

packer = runpy.run_path(str(Path(__file__).with_name('pack-wmo-boss-rooms.py')))
DIRECTORY = 'replay3d-forever-raids'
ROOMS = [
    # The upper landing and spiral staircase share XY with the tower floor.
    dict(asset='hyjal-bandalar', encounter=3337, wmo=7385605, placement=66798487,
         groups=[7385611, 7926210], anchor=[-5050.55, 4870.05, 1086.342445], radius=68, depth=20, height=2.5),
    dict(asset='hyjal-gharalis', encounter=3345, wmo=7377922, placement=66798470,
         groups=[7436955], anchor=[-4909.981771, 4408.064128, 446.61853], radius=88, depth=6, height=10),
    dict(asset='hyjal-kathris', encounter=3346, wmo=7377922, placement=66798470,
         groups=[7385536, 7385537], anchor=[-5348, 3748, 373.414061], radius=88, depth=16, height=10),
]


def sinkhole_water(raw, placement, bounds, materials):
    """Only collapse the liquid grid to a plane if every cell in the crop agrees."""
    offset = raw.index(b'QILM') + 8
    nx, ny, cols, rows, x, y, _, _ = struct.unpack_from('<4I3fH', raw, offset)
    assert nx == cols + 1 and ny == rows + 1 and placement['scale'] == 1024
    values = np.frombuffer(raw, '<f4', nx * ny * 2, offset + 30)[1::2].reshape(ny, nx)
    tiles = np.frombuffer(raw, 'u1', cols * rows, offset + 30 + nx * ny * 8).reshape(rows, cols)
    lo, hi = bounds
    # Enclose the rotated square in WMO space. The crop is centred on the placement.
    extent = np.linalg.norm((hi - lo)[:2]) / 2 + .01
    spacing = 25 / 6
    x0, y0 = np.floor((-extent - np.array([x, y])) / spacing).astype(int)
    x1, y1 = np.ceil((extent - np.array([x, y])) / spacing).astype(int)
    assert 0 <= x0 < x1 <= cols and 0 <= y0 < y1 <= rows
    assert np.all(tiles[y0:y1, x0:x1] == 64)
    heights = values[y0:y1 + 1, x0:x1 + 1]
    assert np.ptp(heights) < 0.001
    level = placement['position'][1] + float(heights[0, 0])

    # The renderer uses one static atlas. Tint a client lake ripple tile and
    # bake it below the platform. No per-frame water pass is required.
    with Image.open(materials / '219901.png') as tile:
        ripples = np.asarray(tile.convert('L'), dtype=float)
    water = np.clip([23, 56, 62] + ripples[:, :, None] * .7, 0, 255)
    Image.fromarray(water.astype('uint8')).save(materials / 'sinkhole-water.png')
    faces = []
    # Small subtiles bound the rasterizer's temporary arrays.
    for i in range(6):
        for j in range(6):
            corners = []
            for u, v in [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]:
                east, north = lo[:2] + (hi - lo)[:2] * [u / 6, v / 6]
                corners.append([east, north, level, u, v])
            for ids in ([0, 1, 2], [0, 2, 3]):
                faces.append(('sinkhole-water', 0, 1., np.array(corners)[ids]))
    return faces, level


def bake(source, dest, spec):
    model = json.loads((source / f"{spec['wmo']}.json").read_bytes())
    model['groups'] = [g for g in model['groups'] if g['id'] in spec['groups']]
    assert [g['id'] for g in model['groups']] == spec['groups']
    placement = next(p for p in model['placements'] if p['uniqueId'] == spec['placement'])
    faces, bounds = packer['room_triangles'](model, spec)
    north, west, elevation = spec['anchor']
    heights = packer['point_heights'](faces, -west, north)
    if not heights or abs(max(heights) - elevation) > .1:
        raise ValueError(f"Missing or obstructed floor at {spec['asset']}")
    materials = source / 'mat'
    evidence = dict(spec, gameBuild='1.60.1.71427', mapId=2981,
                    materials=sorted({tex for tex, _, up, _ in faces if up > .02}))
    if spec['encounter'] == 3345:
        water, level = sinkhole_water((source / '7436955.wmo').read_bytes(), placement, bounds, materials)
        faces.extend(water)
        evidence.update(waterLevel=round(level, 6), waterTexture=219901)
    name = spec['asset']
    metrics = packer['bake'](faces, bounds, materials, dest / f'{name}.json', dest / f'{name}.webp')
    box = [round(float(v), 6) for corner in bounds for v in corner[:2]]
    evidence.update(bounds=box, **metrics)
    (dest / f'{name}-provenance.json').write_text(json.dumps(evidence, indent=2) + '\n', encoding='utf-8')
    print(name, box, metrics, flush=True)
    return dict(instanceId=2981, encounters=[spec['encounter']], mesh=name, texture=name, directory=DIRECTORY,
                bounds=box, topDown=name, topDownBounds=box)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    path = args.destination / 'raid-scene-maps.json'
    manifest = json.loads(path.read_bytes())
    rooms = {item['asset'] for item in ROOMS}
    maps = [entry for entry in manifest['maps'] if entry['mesh'] not in rooms]
    maps.extend(bake(args.source, args.destination, spec) for spec in ROOMS)
    manifest['maps'] = maps
    path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()

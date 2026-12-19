"""Bake the Infinite Realm Barrow Deeps encounter rooms from the installed client WMO."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

# The shared packer filename contains hyphens.
from runpy import run_path


ROOMS = {
    3483: ('barrow-deeps-moonwell-arena', 3, 7584207, 'moonwell', [1013, 620, 659.707], 65, 14),
    3484: ('barrow-deeps-amethrax', 18, 7584222, 'icecave', [774, 22, 639.619], 96, 12),
    3486: ('barrow-deeps-shaman-top-down', 23, 7584227, 'shaman', [404, 8, 638.59], 82, 12),
    3489: ('barrow-deeps-spider-cave', 6, 7584210, 'spidercave', [1192, 289, 529.271], 89, 12),
}


def floor_coverage(mesh, replay):
    """Count the logged planar positions that overlap upward-facing packed floor triangles."""
    vertices = np.array(mesh['positions']).reshape(-1, 3)
    faces = vertices[np.array(mesh['floorIndices']).reshape(-1, 3), :2]
    origin = faces[:, 0]
    side = faces[:, 1] - origin
    far = faces[:, 2] - origin
    determinant = side[:, 0] * far[:, 1] - side[:, 1] * far[:, 0]
    valid = determinant > 1e-8
    origin, side, far, determinant = (arr[valid] for arr in (origin, side, far, determinant))
    coverage = {}
    for kind in ('player', 'boss'):
        points = np.array([
            [-y, x] for track in replay['tracks'] if track['kind'] == kind
            for t, x, y in zip(track['t'], track['x'], track['y']) if t >= 0
        ]).reshape(-1, 2)
        hit = 0
        for batch in np.array_split(points, max(1, (len(points) + 127) // 128)):
            delta = batch[:, None] - origin
            u = (delta[:, :, 0] * far[:, 1] - delta[:, :, 1] * far[:, 0]) / determinant
            v = (side[:, 0] * delta[:, :, 1] - side[:, 1] * delta[:, :, 0]) / determinant
            hit += int(np.count_nonzero(((u >= -1e-6) & (v >= -1e-6) & (u + v <= 1.000001)).any(axis=1)))
        coverage[kind] = {'positions': len(points), 'onFloor': hit}
    return coverage


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', type=Path, help='Existing Barrow Deeps WMO export with all groups and placements')
    parser.add_argument('materials', type=Path, help='Directory of material FileDataID PNG files')
    parser.add_argument('output', type=Path)
    parser.add_argument('--material-override', type=Path, action='append', default=[], help='Extra FileDataID PNG from the same build')
    parser.add_argument('--replay', type=Path, help='Optional sanitized replay coordinates for coverage validation')
    parser.add_argument('--build', default='1.60.1.71346', help='Client build used for WMO and material exports')
    parser.add_argument('--encounter', type=int, choices=ROOMS, default=3484)
    args = parser.parse_args()
    asset, group_index, group_file_id, group_name, anchor, radius, height = ROOMS[args.encounter]
    room = dict(anchor=anchor, placement=68197471, radius=radius, depth=height, height=height)
    packer = run_path(Path(__file__).with_name('pack-wmo-boss-rooms.py'))
    model_raw = args.model.read_bytes()
    model = json.loads(model_raw)
    group = model['groups'][group_index]
    assert group['fdid'] == group_file_id and group['name'].lower() == group_name
    model['groups'] = [group, model['groups'][2]] if args.encounter == 3489 else [group]
    if args.encounter == 3489:
        if any(not g.get('uv2') or len(g.get('col', [])) < 2 for g in model['groups']):
            raise ValueError('SpiderCave requires uv2 (second MOTV) and col (both MOCV arrays) for groups 6 and 2')
        room['two_layer_diffuse'] = True
    faces, bounds = packer['room_triangles'](model, room)
    height_error = min(abs(z - anchor[2]) for z in packer['point_heights'](faces, -anchor[1], anchor[0]))
    if height_error > 0.02:
        raise ValueError(f'Native WMO floor anchor mismatch of {height_error:.3f} yd')
    textures = sorted(packer['floor_textures'](faces))
    material_overrides = {source.stem: source for source in args.material_override}
    args.output.mkdir(parents=True, exist_ok=True)
    mesh_path = args.output / f'{asset}.json'
    image_path = args.output / f'{asset}.webp'
    with TemporaryDirectory(prefix='openlogs-amethrax-materials-') as temp:
        texture_dir = Path(temp)
        material_hashes = {}
        for texture in textures:
            source = material_overrides.get(str(texture), args.materials / f'{texture}.png')
            payload = source.read_bytes()
            material_hashes[texture] = hashlib.sha256(payload).hexdigest()
            (texture_dir / f'{texture}.png').write_bytes(payload)
        metrics = packer['bake'](faces, bounds, texture_dir, mesh_path, image_path)
    lower, upper = bounds
    projection_bounds = [float(lower[0]), float(lower[1]), float(upper[0]), float(upper[1])]
    report = {
        'product': 'wowf',
        'locale': 'zhCN',
        'build': args.build,
        'raidMapId': 3052,
        'encounterId': args.encounter,
        'wmoFileDataId': 7556031,
        'wmoGroupFileDataId': group_file_id,
        'wmoGroupFileDataIds': [source_group['fdid'] for source_group in model['groups']],
        'wmoGroupIndex': group_index,
        'wmoGroupName': group['name'],
        'wmoExportSha256': hashlib.sha256(model_raw).hexdigest(),
        'source': 'Installed Chinese client WMO and materials. Additional material PNGs exported from the same local CASC by Lycheedev 4.0.6.',
        'projection': 'North-up; image x increases east, image y increases south. Combat log x is north and y is west.',
        'bounds': projection_bounds,
        'logBounds': {'minX': lower[1], 'maxX': upper[1], 'minY': -upper[0], 'maxY': -lower[0]},
        'image': f'replay3d-forever-raids/{asset}.webp',
        'anchorLogXYZ': anchor,
        'anchorErrorYd': round(height_error, 6),
        'materialSha256': material_hashes,
        'imageSha256': hashlib.sha256(image_path.read_bytes()).hexdigest(),
        **metrics,
    }
    if args.replay:
        replay = json.loads(args.replay.read_text(encoding='utf-8'))
        assert replay['instanceId'] == 3052 and replay['encounterId'] == args.encounter
        coverage = floor_coverage(json.loads(mesh_path.read_text(encoding='utf-8')), replay)
        report['verifiedReplay'] = {
            **({'durationMs': replay['durationMs']} if 'durationMs' in replay else {}),
            'coverage': coverage,
            'sampledOnly': 'durationMs' not in replay,
            'limitation': 'The combat log has planar coordinates and no measured elevation.',
        }
        min_coverage = .95
        if not coverage['player']['positions'] or coverage['player']['onFloor'] / coverage['player']['positions'] < min_coverage:
            raise ValueError(f'Insufficient player coverage: {coverage}')
    (args.output / f'{asset}-provenance.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()

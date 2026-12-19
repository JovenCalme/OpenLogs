"""Render calibrated native-WMO floor overviews for the three Forever dungeons."""

import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[2]
NAMES = {229: '黑石塔', 289: '通灵学院', 329: '斯坦索姆'}
BUILD = '1.60.1.71346'
GAP = -100000
HALF_WORLD = 51200 / 3
MAX_PIXELS = 2048
PAD = 3


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def native_geometry(payload):
    file = ROOT / 'ui/scripts/pack-wmo-boss-rooms.py'
    spec = importlib.util.spec_from_file_location('packer', file)
    packer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(packer)
    p = payload['placement']
    assert abs(p['rotation'][0]) < .01 and abs(p['rotation'][2]) < .01
    assert p['scale'] == 1024
    groups, all_vertices = [], []
    for g in payload['groups']:
        world = packer.native_vertices(g, p)
        all_vertices.append(world)
        faces = world[np.array(g['t'], dtype=int).reshape(-1, 3)]
        normal = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
        area = np.linalg.norm(normal, axis=1)
        visible = np.zeros(len(faces), dtype=bool)
        for b in g['b']:
            material = b['possibleBox2'][2] if b['flags'] & 2 else b['materialID']
            if payload['materials'][material]['blendMode'] != 0:
                continue
            start = b['firstFace'] // 3
            visible[start:start + b['numFaces'] // 3] = True
        groups.append(faces[visible & (area > .003) & (normal[:, 2] / np.maximum(area, 1e-9) > .5)])

    all_vertices = np.concatenate(all_vertices)
    world_min, world_max = all_vertices.min(axis=0), all_vertices.max(axis=0)
    if p.get('wdtOrigin'):
        lo, hi = np.minimum(p['upperExtents'], p['lowerExtents']), np.maximum(p['upperExtents'], p['lowerExtents'])
        origin = 0
    else:
        lo, hi = p['lowerBounds'], p['upperBounds']
        origin = HALF_WORLD
    source_min = np.array([lo[0] - origin, origin - hi[2], lo[1]])
    source_max = np.array([hi[0] - origin, origin - lo[2], hi[1]])
    extent_penetration = max(0, float(np.max(np.r_[source_min - world_min, world_max - source_max])))

    return np.concatenate(groups), {
        'actualMin': world_min.tolist(), 'actualMax': world_max.tolist(),
        'placementMin': source_min.tolist(), 'placementMax': source_max.tolist(),
        'maxOutsidePlacementExtentYd': extent_penetration,
    }


def render(triangles):
    verts = triangles.reshape(-1, 3)
    lower = verts.min(axis=0)[:2] - PAD
    upper = verts.max(axis=0)[:2] + PAD
    size = upper - lower
    dims = tuple(np.maximum(1, np.rint(size / size.max() * MAX_PIXELS)).astype(int))
    screen = (triangles[:, :, :2] - lower) / size
    screen[:, :, 1] = 1 - screen[:, :, 1]
    screen = np.rint(screen * np.array(dims)).astype(int)
    z = np.rint(triangles[:, :, 2].mean(axis=1) * 10).astype(int)
    ordered = np.argsort(z)
    high = Image.new('I', dims, GAP)
    low = Image.new('I', dims, GAP)
    for target, order in ((high, ordered), (low, ordered[::-1])):
        draw = ImageDraw.Draw(target)
        for i in order:
            draw.polygon([tuple(point) for point in screen[i]], fill=int(z[i]))
    top, bottom = np.array(high), np.array(low)
    floor = bottom != GAP
    if not floor.any():
        raise ValueError('No projected WMO floor')
    overlap = floor & (top - bottom >= 120)
    p10, p90 = np.quantile(bottom[floor], [.1, .9])
    shade = np.clip((bottom - p10) / max(1, p90 - p10), 0, 1)
    rgb = np.full((*top.shape, 3), (24, 27, 32), dtype=np.uint8)
    rgb[floor] = (np.array([67, 81, 95]) + shade[floor, None] * np.array([53, 47, 38])).astype(np.uint8)
    rgb[overlap] = np.clip(rgb[overlap].astype(int) + [10, -1, -2], 0, 255)
    outline = floor & ~(
        np.roll(floor, 1, axis=0) & np.roll(floor, -1, axis=0)
        & np.roll(floor, 1, axis=1) & np.roll(floor, -1, axis=1)
    )
    rgb[outline] = [143, 161, 175]
    return Image.fromarray(rgb), np.r_[lower, upper], floor, float(overlap.sum() / floor.sum())


def verify_tracks(fixture, id, bounds, floor):
    west, south, east, north = bounds
    height, width = floor.shape
    players = []
    # Raster check and a separate 2-yard tolerance show how many XY points fall in the
    # projected geometry. The tolerance does not affect the output bounds or image.
    radius_px = max(1, int(np.floor(min(width / (east-west), height / (north-south)) * 2 / 2**.5)))
    near_floor = np.array(Image.fromarray(floor.astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * radius_px + 1))) != 0
    for bundle in fixture['bundles']:
        for fight in bundle['fights']:
            if fight.get('instanceId') != id:
                continue
            row = {
                'source': bundle['source'], 'index': fight['index'], 'encounterId': fight['encounterId'],
                'inBounds': 0, 'onFloorPixels': 0, 'withinTwoYardsOfFloorPixels': 0, 'points': 0,
            }
            ids = {unit['actor'] for unit in fight['units'] if unit['kind'] == 'player'}
            for track in fight['tracks']:
                if track['actor'] not in ids:
                    continue
                northing, easting = np.array(track['x']), -np.array(track['y'])
                visible = (easting >= west) & (easting <= east) & (northing >= south) & (northing <= north)
                x = np.clip(np.rint((easting[visible] - west) / (east - west) * width).astype(int), 0, width-1)
                y = np.clip(np.rint((north - northing[visible]) / (north - south) * height).astype(int), 0, height-1)
                row['inBounds'] += int(visible.sum())
                row['onFloorPixels'] += int(floor[y,x].sum())
                row['withinTwoYardsOfFloorPixels'] += int(near_floor[y,x].sum())
                row['points'] += len(northing)
            players.append(row)
    return players


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Directory of native wmo-{instance}.json exports')
    parser.add_argument('fixtures', type=Path, help='Anonymized replay bundles with complete tracks')
    parser.add_argument('encounters', type=Path, help='Lycheedev DungeonEncounter JSON export')
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    fixture_path = args.fixtures
    fixture = read(fixture_path)
    encounter_table = read(args.encounters)['data']['rows']
    maps, report = [], []
    for id, name in NAMES.items():
        source = args.source / f'wmo-{id}.json'
        payload = read(source)
        assert not payload['missing'] and payload['expectedGroups'] == len(payload['groups'])
        triangles, extent = native_geometry(payload)
        image, bounds, floor, overlap = render(triangles)
        key = f'forever-{id}-runs'
        destination = args.output / f'{key}.webp'
        image.save(destination, 'WEBP', lossless=True, method=4)
        row = dict(instanceId=id, name=name, directory=args.output.name, topDown=key,
                   topDownBounds=[round(float(q), 6) for q in bounds],
                   encounters=sorted(set(r['ID'] for r in encounter_table if r['MapID'] == id)), coverage='overview')
        maps.append(row)
        checks = verify_tracks(fixture, id, bounds, floor)
        summary = {field: sum(check[field] for check in checks)
                   for field in ('points', 'inBounds', 'onFloorPixels', 'withinTwoYardsOfFloorPixels')}
        assert summary['points'] > 0 and summary['points'] == summary['inBounds'], (id, summary, checks)
        report.append(dict(
            **row, product='wowf', locale='zhCN', build=BUILD, wdtFileDataId=payload['wdt'],
            wmoFileDataId=payload['placement']['id'], wmoPath=payload['placement']['wmoPath'],
            adtFileDataId=payload['placement'].get('adtFileDataId'),
            wmoGroups=len(payload['groups']), nativeFloorTriangles=len(triangles),
            textureSha256=digest(destination), textureSize=list(image.size), sourceExportSha256=digest(source),
            placementExtentCheck=extent, overlappingFloorShare=overlap,
            verificationFixtureSha256=digest(fixture_path), fightChecks=checks, pointSummary=summary,
            projection='Native east-right, north-up. Upward opaque triangles. Lowest visible floor at overlapping XY.',
            limitations='Main dungeon WMO only. No outdoor ADT fills or separate buildings. No logged Z. Bounds checks use full player tracks from available boss fixtures only.',
        ))
        print(id, summary, 'overlap', round(overlap, 4), 'extent', extent)
    for filename, value in [('runs-maps.json', {'maps': maps}), ('runs-provenance.json', report)]:
        data = json.dumps(value, ensure_ascii=False, indent=2) + '\n'
        (args.output / filename).write_text(data, encoding='utf-8')


if __name__ == '__main__':
    main()

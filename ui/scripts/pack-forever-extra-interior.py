"""Render north-up floor overviews from client-native global WMO geometry."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw


def apply_transform(vertices, placement):
    assert placement['flags'] & 8
    if 'uniqueId' not in placement:
        assert placement['position'] == [0, 0, 0] and placement['rotation'] == [0, 0, 0]
        assert placement['scale'] == 1024
        return np.column_stack((-vertices[:, 2], -vertices[:, 0], vertices[:, 1]))
    x, y, z = placement['position']
    tilt, turn, roll = placement['rotation']
    assert abs(tilt) < .01 and abs(roll) < .01
    turn = np.radians(turn)
    scale = placement['scale']/1024 if placement['flags'] & 4 else 1
    east, north, up = -vertices[:, 2]*scale, -vertices[:, 0]*scale, vertices[:, 1]*scale
    origin = 51200/3
    return np.column_stack((east*np.cos(turn)-north*np.sin(turn)+x-origin, east*np.sin(turn)+north*np.cos(turn)+origin-z, up+y))


def floors(wmo):
    source = wmo['placement']
    all_vertices = []
    triangles = []
    for group in wmo['groups']:
        world = apply_transform(np.array(group['v'], dtype=float).reshape(-1, 3), source)
        all_vertices.append(world)
        faces = world[np.array(group['t'], dtype=int).reshape(-1, 3)]
        normals = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
        area = np.linalg.norm(normals, axis=1)
        material = np.full(len(faces), -1, dtype=int)
        for batch in group['b']:
            if batch['flags'] & 2:
                material_index = batch['possibleBox2'][2]
            else:
                material_index = batch['materialID']
            if wmo['materials'][material_index]['blendMode'] != 0:
                continue
            first = batch['firstFace'] // 3
            material[first:first + batch['numFaces'] // 3] = material_index
        triangles.append(faces[(area > .003) & (normals[:, 2] / np.maximum(area, 1e-9) > .55) & (material >= 0)])
    source_extent = np.concatenate(all_vertices)
    if 'uniqueId' in source:
        lower, upper = source['lowerBounds'], source['upperBounds']
        origin = 51200/3
        expected_min = [lower[0]-origin, origin-upper[2], lower[1]]
        expected_max = [upper[0]-origin, origin-lower[2], upper[1]]
        # ADT MODF bounds may be conservative boxes around the placed geometry.
        error = max(0, float(np.max(np.array(expected_min)-source_extent.min(axis=0))),
                    float(np.max(source_extent.max(axis=0)-np.array(expected_max))))
    else:
        lower, upper = source['upperExtents'], source['lowerExtents']
        expected_min = [lower[0], -upper[2], lower[1]]
        expected_max = [upper[0], -lower[2], upper[1]]
        error = max(np.max(np.abs(source_extent.min(axis=0) - expected_min)),
                    np.max(np.abs(source_extent.max(axis=0) - expected_max)))
    assert error < .25, (wmo['fileDataId'], error)
    return np.concatenate(triangles), float(error)


def render(triangles, resolution=1024):
    # Draw the lowest floor when layers overlap. Elevation is used only to select
    # the native geometry and is not asserted for any logged combat actor.
    points = triangles.reshape((-1, 3))
    lower = points.min(axis=0)[:2] - 2
    upper = points.max(axis=0)[:2] + 2
    size = upper - lower
    dims = tuple(np.maximum(1, np.rint(size / size.max() * resolution)).astype(int))
    screen = (triangles[:, :, :2] - lower) / size
    screen[:, :, 1] = 1 - screen[:, :, 1]
    screen = np.rint(screen * np.array(dims)).astype(int)
    s = triangles[:, :, 2].mean(axis=1)
    sorted_faces = np.argsort(s)
    high = Image.new('I', dims, -100000)
    low = Image.new('I', dims, -100000)
    high_draw, low_draw = ImageDraw.Draw(high), ImageDraw.Draw(low)
    for i in sorted_faces:
        polygon = [tuple(point) for point in screen[i]]
        high_draw.polygon(polygon, fill=int(round(s[i] * 10)))
    for i in sorted_faces[::-1]:
        polygon = [tuple(point) for point in screen[i]]
        low_draw.polygon(polygon, fill=int(round(s[i] * 10)))
    top, bottom = np.array(high), np.array(low)
    mask = bottom > -100000
    if not mask.any():
        raise ValueError('No visible native WMO floor')
    # Use a subdued contour ramp so the normal replay marks stay legible.
    p10, p90 = np.quantile(bottom[mask], [.1, .9])
    value = np.clip((bottom - p10) / max(1, p90 - p10), 0, 1)
    rgb = np.full((*top.shape, 3), (27, 30, 33), dtype=np.uint8)
    rgb[mask] = (np.array([84, 98, 108]) + value[mask, None] * np.array([47, 41, 32])).astype(np.uint8)
    outline = mask & ~(np.roll(mask, 1, axis=0) & np.roll(mask, -1, axis=0) &
                       np.roll(mask, 1, axis=1) & np.roll(mask, -1, axis=1))
    rgb[outline] = [165, 176, 177]
    depth_steps = mask & (abs(bottom - np.roll(bottom, 1, axis=0)) >= 40) & ~outline
    rgb[depth_steps] = (rgb[depth_steps] * 1.15).astype(np.uint8)
    overlaps = ((top-bottom>=120)&mask).sum()/mask.sum()
    bounds = [round(float(n),6) for n in (*lower,*upper)]
    return Image.fromarray(rgb), bounds, float(overlaps)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('source', type=Path)
    cli.add_argument('output', type=Path)
    cli.add_argument('ids', nargs='+', type=int)
    args = cli.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    entries, audit = [], []
    for id in args.ids:
        path = args.source / f'wmo-{id}.json'
        if not path.exists():
            path = args.source / f'placed-{id}.json'
        payload = path.read_bytes()
        wmo = json.loads(payload)
        assert wmo['id'] == id and not wmo.get('problems')
        sources = wmo.get('sources', [wmo])
        assert all(not source['missing'] for source in sources)
        models = [floors(source) for source in sources]
        triangles = np.concatenate([model[0] for model in models])
        calibration = max(model[1] for model in models)
        image, bounds, overlap = render(triangles)
        key = f'forever-{id}-interior'
        filename = args.output / f'{key}.webp'
        image.save(filename,'WEBP',lossless=True,method=4)
        coverage = 'interior' if overlap < .035 else 'overview'
        entry = dict(instanceId=id,name=wmo['name'],directory=args.output.name,topDown=key,
                     topDownBounds=bounds,encounters=wmo['encounters'],coverage=coverage)
        entries.append(entry)
        audit.append(dict(**entry,build='1.60.1.71346',product='wowf',locale='zhCN',
                          wdtFileDataId=wmo.get('wdtFileDataId', wmo.get('fdid')),
                          wmoSources=[dict(fileDataId=source['fileDataId'],path=source['wmoPath'],placement=source['placement']) for source in sources],
                          wmoGroups=sum(len(source['groups']) for source in sources),floorTriangleCount=len(triangles),worldExtentErrorYd=calibration,
                          overlappingFloorShare=overlap,textureSize=list(image.size),
                          sourceExportSha256=hashlib.sha256(payload).hexdigest(),
                          textureSha256=hashlib.sha256(filename.read_bytes()).hexdigest(),
                          projection='East-right, north-up. Upward, opaque native geometry.',
                          limitation='No matching encounter log. Overlapping XY floors show the lowest upward face.'))
        print(id, coverage, len(triangles), round(overlap,3), bounds, calibration)
    # Keep the standalone data format so runtime policy can decide whether to show overviews.
    for filename,data in [('indoor-maps.json',dict(maps=entries)),('indoor-provenance.json',audit)]:
        (args.output/filename).write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')


if __name__ == '__main__':
    main()

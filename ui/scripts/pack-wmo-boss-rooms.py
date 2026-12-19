"""Bake roofless native-WMO encounter rooms for the replay renderer.

Offline tool using NumPy and Pillow. Input is JSON from the installed client's
WMO loader (groups, placements, and materials), room anchors in combat-log
coordinates, and PNGs named for their source FileDataIDs. Use --textures first
to enumerate the PNGs to decode from the same build.
"""

import argparse
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image


ATLAS_SIZE = 2048
HALF_WORLD = 51200 / 3


def clip(polygon, axis, boundary, keep_above):
    if not polygon:
        return []
    result = []
    for i, a in enumerate(polygon):
        b = polygon[(i + 1) % len(polygon)]
        a_in = a[axis] >= boundary if keep_above else a[axis] <= boundary
        b_in = b[axis] >= boundary if keep_above else b[axis] <= boundary
        if a_in:
            result.append(a)
        if a_in != b_in:
            result.append(a + (b - a) * ((boundary - a[axis]) / (b[axis] - a[axis])))
    return result


def native_vertices(group, placement):
    obj = np.array(group['v'], dtype=np.float64).reshape((-1, 3))
    turn = np.radians(placement['rotation'][1])
    scale = placement['scale'] / 1024
    east, north, elevation = -obj[:, 2] * scale, -obj[:, 0] * scale, obj[:, 1] * scale
    x, y, z = placement['position']
    origin = 0 if placement.get('wdtOrigin') else HALF_WORLD
    return np.column_stack((
        np.cos(turn) * east - np.sin(turn) * north + x - origin,
        np.sin(turn) * east + np.cos(turn) * north + origin - z,
        elevation + y,
    ))


def material_texture(material):
    if material['shader'] == 23:
        return material['texture2']
    return material['texture1'] or material['texture2']


def floor_textures(faces):
    return {file_id for texture, _, up, _ in faces if up > 0.02
            for file_id in (texture if isinstance(texture, tuple) else (texture,))}


def room_triangles(model, room):
    north, west, height = room['anchor']
    east = -west
    radius = room.get('radius', 54)
    minimum = np.array([east - radius, north - radius, height - room.get('depth', 6)])
    maximum = np.array([east + radius, north + radius, height + room.get('height', 5)])
    if 'sceneBounds' in room:
        minimum = np.array(room['sceneBounds']['min'])
        maximum = np.array(room['sceneBounds']['max'])
    placement = next(placement for placement in model['placements'] if placement['uniqueId'] == room['placement'])
    if abs(placement['rotation'][0]) > 0.01 or abs(placement['rotation'][2]) > 0.01:
        raise ValueError('Room packer requires a level WMO placement')
    faces = []
    materials = model['m']
    for group in model['groups']:
        if 'groups' in room and group['group'] not in room['groups']:
            continue
        verts = native_vertices(group, placement)
        uv = np.array(group['uv']).reshape((-1, 2))
        if np.any(verts.min(axis=0) > maximum) or np.any(verts.max(axis=0) < minimum):
            continue
        vertex_data = np.column_stack((verts, uv))
        layered = room.get('two_layer_diffuse', False)
        if layered:
            # Keep UV1 and the second MOCV alpha attached to each vertex so
            # the room cut planes also interpolate material transitions.
            uv2 = np.asarray(group['uv2']).reshape(-1, 2)
            weight = np.asarray(group['col'][1]).reshape(-1, 4)[:, 3] / 255.
            vertex_data = np.column_stack((vertex_data, uv2, weight))
        indices = np.array(group['t']).reshape((-1, 3))
        tri = verts[indices]
        bounded = (tri.min(axis=1) <= maximum).all(axis=1) & (tri.max(axis=1) >= minimum).all(axis=1)
        normals = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        area = np.linalg.norm(normals, axis=1)
        up = normals[:, 2] / np.maximum(area, 1e-9)
        batches = np.full(len(indices), -1, dtype=np.int32)
        for batch in group['b']:
            material = batch['possibleBox2'][2] if batch['flags'] & 2 else batch['materialID']
            start = batch['firstFace'] // 3
            batches[start:start + batch['numFaces'] // 3] = material
        for i in np.flatnonzero(bounded & (area > 0.003) & (up >= -0.4) & (batches >= 0)):
            material = materials[batches[i]]
            texture = material_texture(material)
            blend_mode = material['blendMode']
            if not texture or blend_mode not in (0, 1, 2):
                continue
            if layered and material['shader'] == 13 and material['texture2']:
                texture = (texture, material['texture2'])
            poly = list(vertex_data[indices[i]])
            for axis in range(3):
                poly = clip(clip(poly, axis, minimum[axis], True), axis, maximum[axis], False)
            for j in range(1, len(poly) - 1):
                faces.append((texture, blend_mode, up[i], np.array([poly[0], poly[j], poly[j + 1]])))
    return faces, (minimum, maximum)


def point_heights(faces, x, y):
    heights = []
    for _, blend_mode, up, (a, b, c) in faces:
        if blend_mode != 0 or up <= 0.55:
            continue
        side, far = b - a, c - a
        den = side[0] * far[1] - side[1] * far[0]
        if den <= 1e-8:
            continue
        u = ((x - a[0]) * far[1] - (y - a[1]) * far[0]) / den
        v = (side[0] * (y - a[1]) - side[1] * (x - a[0])) / den
        if u >= -1e-6 and v >= -1e-6 and u + v <= 1.000001:
            heights.append(float(a[2] + u * side[2] + v * far[2]))
    return heights


def sample_uv(bitmap, u, v):
    """Bilinear sampling with repeating texture coordinates."""
    source_u = np.mod(u, 1) * bitmap.shape[1]
    source_v = np.mod(v, 1) * bitmap.shape[0]
    left, top = source_u.astype(int), source_v.astype(int)
    right, bottom = (left + 1) % bitmap.shape[1], (top + 1) % bitmap.shape[0]
    fx, fy = (source_u - left)[:, None], (source_v - top)[:, None]
    sample = (bitmap[top, left] * (1 - fx) + bitmap[top, right] * fx) * (1 - fy)
    sample += (bitmap[bottom, left] * (1 - fx) + bitmap[bottom, right] * fx) * fy
    return sample


def bake(faces, bounds, texture_dir, mesh_path, texture_path, *, map_projection=None):
    minimum, maximum = bounds
    extent = maximum - minimum

    def uv(vertex):
        return [(vertex[0] - minimum[0]) / extent[0], (maximum[1] - vertex[1]) / extent[1]]

    @lru_cache(maxsize=80)
    def image(file_id):
        with Image.open(texture_dir / f'{file_id}.png') as source:
            return np.array(source.convert('RGBA'))

    color = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), (47, 45, 42), dtype=np.uint8)
    depth = np.full((ATLAS_SIZE, ATLAS_SIZE), -np.inf, dtype=np.float32)
    positions, uvs, indices, floor_indices = [], [], [], []
    lookup = {}

    def index(vertex):
        xyz = tuple(np.round(vertex[:3], 3))
        if xyz not in lookup:
            lookup[xyz] = len(positions) // 3
            positions.extend(xyz)
            uvs.extend(min(1, max(0, round(value, 6))) for value in uv(xyz))
        return lookup[xyz]

    for texture, blend, up, triangle in sorted(faces, key=lambda row: row[1] != 0):
        if blend == 0:
            tri_indices = [index(vertex) for vertex in triangle]
            if len(set(tri_indices)) == 3:
                indices.extend(tri_indices)
                if up > 0.55:
                    floor_indices.extend(tri_indices)
        if up <= 0.02:
            continue
        a, b, c = triangle
        screen = np.array([uv(vertex) for vertex in triangle]) * ATLAS_SIZE - 0.5
        lo = np.maximum(0, np.ceil(screen.min(axis=0)).astype(int))
        hi = np.minimum(ATLAS_SIZE - 1, np.floor(screen.max(axis=0)).astype(int))
        if np.any(lo > hi):
            continue
        x0, y0 = lo
        x1, y1 = hi
        xx, yy = np.meshgrid(np.arange(x0, x1 + 1) - screen[0, 0], np.arange(y0, y1 + 1) - screen[0, 1])
        s, t = screen[1] - screen[0], screen[2] - screen[0]
        den = s[0] * t[1] - s[1] * t[0]
        if abs(den) <= 1e-9:
            continue
        u = (xx * t[1] - yy * t[0]) / den
        v = (yy * s[0] - xx * s[1]) / den
        z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])
        old = depth[y0:y1 + 1, x0:x1 + 1]
        mask = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1.000001)
        mask &= (z >= old - 0.03) & (z <= old + 0.5) if blend else z > old
        if not np.any(mask):
            continue
        # Rasterize both layers once. No extra texture lookup at replay time.
        du, dv = u[mask], v[mask]

        def interpolate(k):
            return a[k] + du * (b[k] - a[k]) + dv * (c[k] - a[k])

        if isinstance(texture, tuple):
            weight = np.clip(interpolate(7), 0, 1)[:, None]
            surface = sample_uv(image(texture[0]), interpolate(3), interpolate(4))
            base = sample_uv(image(texture[1]), interpolate(5), interpolate(6))
            sample = surface * weight + base * (1 - weight)
        else:
            sample = sample_uv(image(texture), interpolate(3), interpolate(4))
        dst = color[y0:y1 + 1, x0:x1 + 1]
        if blend:
            alpha = sample[:, 3:4] / 255
            dst[mask] = (dst[mask] * (1 - alpha) + sample[:, :3] * alpha).round().astype(np.uint8)
        else:
            dst[mask] = sample[:, :3].round().astype(np.uint8)
            old[mask] = z[mask]

    covered = int(np.count_nonzero(np.isfinite(depth)))
    if not floor_indices or covered == 0:
        raise ValueError('No textured walkable geometry')
    valid = np.isfinite(depth)
    if map_projection is not None:
        map_path, ground = map_projection
        map_image = ground.copy()
        map_image.paste(Image.fromarray(color), mask=Image.fromarray(valid))
        map_image.save(map_path, 'WEBP', quality=89, method=4)
    # Extend the last painted edge a few texels to prevent dark mipmap seams.
    for _ in range(4):
        for axis in (0, 1):
            for step in (-1, 1):
                fill = np.roll(valid, step, axis=axis) & ~valid
                border = 0 if step > 0 else -1
                if axis == 0:
                    fill[border, :] = False
                else:
                    fill[:, border] = False
                color[fill] = np.roll(color, step, axis=axis)[fill]
                valid |= fill

    asset = {'positions': positions, 'indices': indices, 'uvs': uvs, 'floorIndices': floor_indices}
    mesh_path.write_text(json.dumps(asset, separators=(',', ':')), encoding='utf-8')
    Image.fromarray(color).save(texture_path, 'WEBP', quality=89, method=4)
    return {'vertices': len(positions) // 3, 'triangles': len(indices) // 3, 'floorTriangles': len(floor_indices) // 3,
            'texels': covered}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rooms', type=Path, help='Room records including WMO source, placement, anchor and scenes')
    parser.add_argument('output', type=Path)
    parser.add_argument('--textures', action='store_true', help='List texture FileDataIDs without baking')
    parser.add_argument('--select', type=int, action='append', help='Bake only selected primary encounter IDs')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    spec = json.loads(args.rooms.read_text(encoding='utf-8'))
    wmos = {}
    textures = set()
    report = []
    for room in spec['rooms']:
        if args.select and room['encounters'][0] not in args.select:
            continue
        model = room['wmo']
        if model not in wmos:
            wmos[model] = json.loads((args.rooms.parent / f'{model}.json').read_text(encoding='utf-8'))
        faces, bounds = room_triangles(wmos[model], room)
        north, west, elevation = room['anchor']
        heights = point_heights(faces, -west, north)
        height_error = min((abs(value - elevation) for value in heights), default=float('inf'))
        if height_error > room.get('tolerance', 0.4):
            raise ValueError(f"Encounter {room['encounters'][0]} failed floor anchor check by {height_error:.3f} yd")
        room_textures = floor_textures(faces)
        textures.update(room_textures)
        if args.textures:
            continue
        key = f"forever-{room['mapId']}-{room['encounters'][0]}"
        metrics = bake(faces, bounds, args.rooms.parent / 'mat', args.output / f'{key}.json', args.output / f'{key}.webp')
        report.append({**room, 'asset': key, 'anchorErrorYd': round(height_error, 4), 'materials': sorted(room_textures), **metrics})
        print(key, metrics, flush=True)
    if args.textures:
        print(json.dumps(sorted(textures)))
    else:
        filename = 'rooms-provenance.json' if not args.select else 'rooms-' + '-'.join(map(str, args.select)) + '.json'
        (args.output / filename).write_text(json.dumps({**spec, 'rooms': report}, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()

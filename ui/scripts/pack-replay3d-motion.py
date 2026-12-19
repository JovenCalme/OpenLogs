"""Bake selected local-client glTF animations onto the existing replay meshes.

Input folders, named by replay mesh key, contain glTF exports from WoW MCP.
Run from the checkout with Python and NumPy (offline asset tooling).
"""

import argparse
import gzip
import json
import re
import struct
from collections import Counter
from functools import lru_cache
from pathlib import Path

import numpy as np


REPO = Path(__file__).resolve().parents[1]
PUBLIC = REPO / 'public'
FPS = 24
CLIPS = ((0, 25), (5, 4), (51, 52, 56), (53, 54, 55), (16, 17, 18, 19, 57, 118), (1, 65))
# Only clips whose standing contact was checked against the static mesh and a real replay.
ALIGN_STAND_CONTACT = {'abyss-sszorak'}
TYPES = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
COMPONENTS = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}


class Gltf:
    def __init__(self, path):
        self.path = path
        self.doc = json.loads(path.read_text(encoding='utf8'))

    @lru_cache(maxsize=32)
    def buffer(self, i):
        return (self.path.parent / self.doc['buffers'][i]['uri']).read_bytes()

    def accessor(self, i):
        accessor = self.doc['accessors'][i]
        view = self.doc['bufferViews'][accessor['bufferView']]
        dtype = np.dtype(COMPONENTS[accessor['componentType']])
        components = TYPES[accessor['type']]
        start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        return np.ndarray((accessor['count'], components), dtype=dtype, buffer=self.buffer(view['buffer']),
                          offset=start, strides=(view.get('byteStride', components * dtype.itemsize), dtype.itemsize))


class PointLookup:
    def __init__(self, points):
        self.order = np.argsort(points[:, 0], kind='stable')
        self.points = points[self.order]
        self.x = self.points[:, 0]

    def query(self, targets, tolerance):
        """Restrict nearest neighbours to the coordinate tolerance used by the fitter."""
        first = np.searchsorted(self.x, targets[:, 0] - tolerance)
        last = np.searchsorted(self.x, targets[:, 0] + tolerance, side='right')
        distances = np.full(len(targets), np.inf)
        indices = np.zeros(len(targets), dtype=np.int64)
        for i in np.flatnonzero(first < last):
            begin = first[i]
            delta = self.points[begin:last[i]] - targets[i]
            squared = np.einsum('ij,ij->i', delta, delta)
            closest = squared.argmin()
            distances[i] = squared[closest] ** .5
            indices[i] = self.order[begin + closest]
        return distances, indices


def replay_vertex_mapping(raw, target):
    """The packed meshes omit some native geosets and re-index by position + atlas UV."""
    coords = raw[:, [0, 2, 1]] * [1, -1, 1]
    candidates = [np.ptp(coords[:, 2])]
    for first, last in [(coords.min(axis=0), target.min(axis=0)), (coords.max(axis=0), target.max(axis=0))]:
        candidates.extend(first[axis] / last[axis] for axis in range(2) if abs(last[axis]) > .05)
    # Different creature displays can include different geosets. Their bounds
    # then differ from the M2 export's default display. XY keeps its origin
    # during packing, so radial directions still identify matching vertices.
    source_xy = np.unique(coords[:, :2], axis=0)
    target_xy = np.unique(target[:, :2], axis=0)
    target_xy = target_xy[np.linalg.norm(target_xy, axis=1) > .05]
    source_angle = np.arctan2(source_xy[:, 1], source_xy[:, 0])
    target_angle = np.arctan2(target_xy[:, 1], target_xy[:, 0])
    order = source_angle.argsort()
    point = np.searchsorted(source_angle[order], target_angle)
    nearby = order[(point[:, None] + np.arange(-8, 8)).clip(0, len(order) - 1)]
    alike = abs(source_angle[nearby] - target_angle[:, None]) < .0006
    sizes = (np.linalg.norm(source_xy[nearby], axis=2) / np.linalg.norm(target_xy, axis=1)[:, None])[alike]
    sizes = sizes[sizes > .05]
    steps = np.rint(np.log(sizes) / .0002).astype(np.int64)
    candidates.extend(np.median(sizes[abs(steps - step) <= 1]) for step, _ in Counter(steps).most_common(6))
    tree = PointLookup(coords)
    planar = PointLookup(coords[:, :2])
    best = (0, None)
    for height in candidates:
        if height <= 0:
            continue
        wanted = target * height
        tolerance = height * .00025
        horizontal_error, index = planar.query(wanted[:, :2], tolerance)
        differences = (coords[index, 2] - wanted[:, 2])[horizontal_error < tolerance]
        bins = np.rint(differences / tolerance).astype(np.int64)
        bases = [coords[:, 2].min(), coords[:, 2].max() - height]
        bases.extend(np.median(differences[bins == bucket]) for bucket, _ in Counter(bins).most_common(3))
        for base in bases:
            distances, closest = tree.query(wanted + [0, 0, base], tolerance)
            good = distances <= tolerance
            score = int(good.sum())
            if score > best[0]:
                best = (score, (height, base, closest, good))
            if score == len(target):
                return best[1]
    if best[0] < len(target) * .999:
        raise ValueError(f'only {best[0]}/{len(target)} matching vertices')
    return best[1]


def bone_order(nodes):
    parents = {child: index for index, node in enumerate(nodes) for child in node.get('children', [])}
    order = []

    def visit(i):
        order.append((i, parents.get(i)))
        for child in nodes[i].get('children', []):
            visit(child)

    for i in range(len(nodes)):
        if i not in parents:
            visit(i)
    return order


def matrices(translation, rotation, scale):
    """Compose batched glTF column-vector TRS matrices from xyzw quaternions."""
    x, y, z, w = np.moveaxis(rotation, -1, 0)
    result = np.zeros((*x.shape, 4, 4), dtype=np.float32)
    result[..., 0, 0] = 1 - 2 * (y * y + z * z)
    result[..., 0, 1] = 2 * (x * y - z * w)
    result[..., 0, 2] = 2 * (x * z + y * w)
    result[..., 1, 0] = 2 * (x * y + z * w)
    result[..., 1, 1] = 1 - 2 * (x * x + z * z)
    result[..., 1, 2] = 2 * (y * z - x * w)
    result[..., 2, 0] = 2 * (x * z - y * w)
    result[..., 2, 1] = 2 * (y * z + x * w)
    result[..., 2, 2] = 1 - 2 * (x * x + y * y)
    result[..., :3, :3] *= scale[..., None, :]
    result[..., :3, 3] = translation
    result[..., 3, 3] = 1
    return result


def skin_palette(gltf, animation, nodes, order, bones, inverse_binds, forward, backward):
    tracks = []
    duration = 0.
    if animation:
        for channel in animation['channels']:
            sampler = animation['samplers'][channel['sampler']]
            time = gltf.accessor(sampler['input'])[:, 0]
            value = gltf.accessor(sampler['output'])
            if not len(time) or len(time) != len(value):
                continue
            path = channel['target']['path']
            if path not in ('translation', 'rotation', 'scale'):
                continue
            tracks.append((channel['target']['node'], path, time, value, sampler.get('interpolation', 'LINEAR')))
            duration = max(duration, float(time[-1]))
    frame_count = max(2, 1 + int(np.ceil(FPS * duration))) if animation else 1
    if frame_count > 540:
        raise ValueError(f'clip duration {duration:.2f}s is unusually long')
    frames = np.linspace(0, duration, frame_count, dtype=np.float32)
    components = {
        path: np.broadcast_to(np.array([node.get(path, initial) for node in nodes], dtype=np.float32),
                              (frame_count, len(nodes), len(initial))).copy()
        for path, initial in [('translation', [0, 0, 0]), ('rotation', [0, 0, 0, 1]), ('scale', [1, 1, 1])]
    }
    for node, path, time, value, interpolation in tracks:
        right = np.searchsorted(time, frames, side='right').clip(1, len(time) - 1)
        left = (right - 1).clip(0)
        a, b = value[left], value[right]
        if interpolation == 'STEP':
            sampled = value[np.searchsorted(time, frames, side='right').clip(1) - 1]
        else:
            fraction = ((frames - time[left]) / np.maximum(time[right] - time[left], 1e-7)).clip(0, 1)[:, None]
            if path == 'rotation':
                b = np.where((a * b).sum(axis=1)[:, None] < 0, -b, b)
            sampled = a + (b - a) * fraction
        if path == 'rotation':
            sampled /= np.maximum(np.linalg.norm(sampled, axis=-1, keepdims=True), 1e-7)
        components[path][:, node] = sampled
    local = matrices(**components)
    for i, parent in order:
        if 'matrix' in nodes[i]:
            local[:, i] = np.array(nodes[i]['matrix']).reshape(4, 4).T
        if parent is not None:
            local[:, i] = local[:, parent] @ local[:, i]
    return (forward @ local[:, bones] @ inverse_binds @ backward)[..., :3, :].astype(np.float32), round(duration * 1000)


def stand_contact_offset(standing_palette, target, joint, weights):
    valid = weights.any(axis=1)
    if not valid.any():
        raise ValueError('the standing clip has no weighted contact vertices')
    points = np.column_stack((target[valid], np.ones(valid.sum(), dtype=np.float32)))
    contact_joints = joint[valid]
    contact_weights = weights[valid].astype(np.float32)
    contact_weights /= contact_weights.sum(axis=1, keepdims=True)
    lows = []
    for frame in standing_palette:
        z = np.einsum('vki,vi->vk', frame[contact_joints, 2, :], points)
        lows.append(np.min(np.sum(z * contact_weights, axis=1)))
    return float(np.median(lows) - np.min(points[:, 2]))


def pack(gltf, target, align_stand_contact=False):
    doc = gltf.doc
    primitive = doc['meshes'][0]['primitives'][0]['attributes']
    skin = doc['skins'][0]
    raw = gltf.accessor(primitive['POSITION'])
    height, base, mapping, good = replay_vertex_mapping(raw, target)
    joint = gltf.accessor(primitive['JOINTS_0'])[mapping].copy()
    weights = gltf.accessor(primitive['WEIGHTS_0'])[mapping].copy()
    if weights.dtype.kind == 'f':
        weights = np.rint(weights.clip(0, 1) * 255).astype(np.uint8)
    else:
        weights = np.rint(weights.astype(np.float32) * (255 / np.iinfo(weights.dtype).max)).astype(np.uint8)
    weights[~good] = 0
    used = np.unique(joint[weights > 0])
    if not 0 < len(used) < 256:
        raise ValueError(f'{len(used)} weighted bones exceeds the byte format')
    nodes = doc['nodes']
    order = bone_order(nodes)
    bones = np.array(skin['joints'])[used]
    inv = gltf.accessor(skin['inverseBindMatrices'])[used].reshape(-1, 4, 4).transpose(0, 2, 1)
    forward = np.array([[1 / height, 0, 0, 0], [0, 0, -1 / height, 0], [0, 1 / height, 0, -base / height], [0, 0, 0, 1]])
    backward = np.linalg.inv(forward)
    rest, _ = skin_palette(gltf, None, nodes, order, bones, inv, forward, backward)
    if np.max(np.abs(rest - np.eye(4)[:3])) > .03:
        raise ValueError('the exported skeleton bind pose differs from the packed mesh')
    joint = np.searchsorted(used, np.where(weights > 0, joint, used[0])).astype(np.uint8)
    vertices = np.column_stack([joint, weights]).tobytes()
    animations = {}
    for animation in doc.get('animations', []):
        match = re.search(r'\(ID (\d+) variation 0\)', animation.get('name', ''))
        if match and animation['channels']:
            animations[int(match[1])] = animation
    width = len(used) * 3
    rows = []
    clips = []
    clip_names = []
    for choices in CLIPS:
        clip = next((animations[i] for i in choices if i in animations), None)
        if clip is None:
            clips.append((0, 0, 0))
            clip_names.append(None)
            continue
        palette, duration = skin_palette(gltf, clip, nodes, order, bones, inv, forward, backward)
        if not duration or not np.isfinite(palette).all() or np.max(np.abs(palette)) >= 16:
            clips.append((0, 0, 0))
            clip_names.append(None)
            continue
        clips.append((sum(len(atlas) for atlas in rows), len(palette), duration))
        rows.append(palette.reshape(-1, width, 4))
        clip_names.append(clip.get('name'))
    if not rows or not any(clip_names[1:]):
        raise ValueError('no native action clips were exported')
    atlas = np.concatenate(rows)
    extra = {}
    if align_stand_contact:
        if not clips[0][1]:
            raise ValueError('a verified standing clip is required to align ground contact')
        offset = stand_contact_offset(rows[0].reshape(-1, len(used), 3, 4), target, joint, weights)
        # Shift every bone by the same baseline. The motion within each clip stays native.
        atlas[:, 2::3, 3] -= offset
        extra['standContactOffset'] = round(offset, 6)
    atlas = atlas.astype('<f2')
    header = struct.pack('<4sHHI', b'O3M1', width, len(atlas), len(target))
    return (header + b''.join(struct.pack('<HHI', *clip) for clip in clips) + vertices + atlas.tobytes(),
            {'vertices': len(target), 'weightedVertices': int(good.sum()), 'bones': len(used), 'clips': clip_names, **extra})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export_root', type=Path)
    parser.add_argument('--output', type=Path, default=PUBLIC / 'replay3d-motion')
    parser.add_argument('--key', action='append', help='Limit packing to the named mesh. May repeat.')
    parser.add_argument('--alias', action='append', default=[], help='A mesh key and export folder, separated by =.')
    args = parser.parse_args()
    aliases = dict(item.split('=', 1) for item in args.alias)
    keys = args.key or sorted({path.name for path in args.export_root.iterdir() if path.is_dir()} | set(aliases))
    args.output.mkdir(parents=True, exist_ok=True)
    records = {}
    failures = {}
    manifest = args.output / 'provenance.json'
    if manifest.exists():
        records = json.loads(manifest.read_text(encoding='utf8'))['models']
    for key in keys:
        try:
            path, = PUBLIC.rglob(f'{key}.json')
            source, = (args.export_root / aliases.get(key, key)).rglob('*.gltf')
            mesh = np.array(json.loads(path.read_text(encoding='utf8'))['positions'], dtype=np.float32).reshape(-1, 3)
            binary, record = pack(Gltf(source), mesh, align_stand_contact=key in ALIGN_STAND_CONTACT)
            name = f'{key}.o3m.gz'
            compressed = gzip.compress(binary, mtime=0)
            (args.output / name).write_bytes(compressed)
            records[key] = {'source': source.name, 'bytes': len(compressed), **record}
            print(key, record['weightedVertices'], record['bones'], sum(map(bool, record['clips'])), len(compressed), flush=True)
        except (ValueError, OSError, KeyError, IndexError) as error:
            failures[key] = str(error)
            print(f'{key}: {error}', flush=True)
    manifest.write_text(json.dumps({'source': 'Local WoW client native M2 animations via WoW MCP glTF', 'frameRate': FPS,
                                    'models': dict(sorted(records.items()))}, indent=2) + '\n', encoding='utf8')
    if args.output.resolve() == PUBLIC / 'replay3d-motion':
        (REPO / 'src/components/replay/scene3dNativeKeys.json').write_text(json.dumps(sorted(records), indent=2) + '\n', encoding='utf8')
    if failures:
        print(f'{len(failures)} model(s) kept on the procedural fallback')


if __name__ == '__main__':
    main()

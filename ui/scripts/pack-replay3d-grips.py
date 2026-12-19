"""Map local client weapon sockets and named hand bones to the existing O3M rigs.

Input attachment data is the raw local CASC M2/SKEL socket table, kept in the
generated manifest so this script can re-check it against the source glTF.
Run with Python and NumPy, using the same export root as the motion packer.
"""

import argparse
import gzip
import json
import re
import runpy
import struct
from pathlib import Path

import numpy as np


MOTION = runpy.run_path(Path(__file__).with_name('pack-replay3d-motion.py'))
PUBLIC = MOTION['PUBLIC']
MANIFEST = PUBLIC / 'replay3d-weapons/grips.json'


def used_bones(gltf, key, target):
    attributes = gltf.doc['meshes'][0]['primitives'][0]['attributes']
    raw = gltf.accessor(attributes['POSITION'])
    height, base, mapping, matched = MOTION['replay_vertex_mapping'](raw, target)
    joint = gltf.accessor(attributes['JOINTS_0'])[mapping]
    weights = gltf.accessor(attributes['WEIGHTS_0'])[mapping]
    if weights.dtype.kind == 'f':
        weights = np.rint(weights.clip(0, 1) * 255).astype(np.uint8)
    else:
        weights = np.rint(weights.astype(np.float32) * (255 / np.iinfo(weights.dtype).max)).astype(np.uint8)
    weights[~matched] = 0
    used = np.unique(joint[weights > 0])
    joint = np.searchsorted(used, np.where(weights > 0, joint, used[0])).astype(np.uint8)
    binary = gzip.decompress((PUBLIC / 'replay3d-motion' / f'{key}.o3m.gz').read_bytes())
    signature, width, frame_count, vertices = struct.unpack_from('<4sHHI', binary)
    start = 12 + len(MOTION['CLIPS']) * 8
    if (signature, width, vertices) != (b'O3M1', len(used) * 3, len(target)):
        raise ValueError('local glTF joints do not match the shipped motion palette dimensions')
    skin = gltf.doc['skins'][0]
    inverse = gltf.accessor(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    if binary[start:start + vertices * 8] != np.column_stack((joint, weights)).tobytes():
        # Exported seams can duplicate a position with different weights. Compare
        # the actual packed animation columns before trusting an inferred joint.
        clips = list(struct.iter_unpack('<HHI', binary[12:start]))
        atlas = np.frombuffer(binary, dtype='<f2', offset=start + vertices * 8).reshape(frame_count, len(used), 3, 4)
        nodes = gltf.doc['nodes']
        order = MOTION['bone_order'](nodes)
        bones = np.asarray(skin['joints'])[used]
        forward = np.array([[1 / height, 0, 0, 0], [0, 0, -1 / height, 0],
                            [0, 1 / height, 0, -base / height], [0, 0, 0, 1]])
        backward = np.linalg.inv(forward)
        for clip, (first, count, duration) in zip(selected_clips(gltf), clips):
            if not count:
                continue
            if clip is None:
                raise ValueError('local glTF omits a shipped motion clip')
            candidate, length = MOTION['skin_palette'](gltf, clip, nodes, order, bones, inverse[used], forward, backward)
            if (count, duration) != (len(candidate), length) or not np.allclose(
                candidate, atlas[first:first + count], atol=.001, rtol=.001
            ):
                raise ValueError('local glTF matrices do not match the shipped motion palette order')
    positions = np.linalg.inv(inverse)[:, :3, 3]
    positions = (positions[:, [0, 2, 1]] * [1, -1, 1] - [0, 0, base]) / height
    return height, base, list(skin['joints']), used.tolist(), positions


def selected_clips(gltf):
    chosen = {}
    for animation in gltf.doc.get('animations', []):
        match = re.search(r'\(ID (\d+) variation 0\)', animation.get('name', ''))
        if match and animation['channels']:
            chosen[int(match[1])] = animation
    return [next((chosen[choice] for choice in choices if choice in chosen), None)
            for choices in MOTION['CLIPS']]


def animated_nodes(gltf):
    nodes = gltf.doc['nodes']
    animated = set()
    defaults = {'translation': [0, 0, 0], 'rotation': [0, 0, 0, 1], 'scale': [1, 1, 1]}
    for clip in selected_clips(gltf):
        if not clip:
            continue
        for channel in clip['channels']:
            target = channel['target']
            node, channel_path = target['node'], target['path']
            if channel_path not in defaults:
                continue
            bind = nodes[node].get(channel_path, defaults[channel_path])
            values = gltf.accessor(clip['samplers'][channel['sampler']]['output'])
            if channel_path == 'rotation':
                values = np.where(np.sum(values * bind, axis=1)[:, None] < 0, -values, values)
            if not np.allclose(values, bind, atol=1e-5, rtol=0):
                animated.add(node)
    return animated


def named_hand(names, ancestry, palette, suffix):
    hand = f'bone_Hand{suffix}'
    direct = next((node for node in palette if names[node] == hand), None)
    if direct is not None:
        return direct
    fingers = [node for node, name in enumerate(names) if re.fullmatch(rf'bone_(Index|Middle|Ring|Pinky)Finger{suffix}', name)]
    if len(fingers) < 2:
        return None
    common = [list(ancestry(node)) for node in fingers]
    return next((node for node in common[0] if node in palette and 'Arm' not in names[node]
                 and 'Shoulder' not in names[node] and all(node in chain for chain in common)), None)


def grips(gltf, key, target, native):
    height, base, skin, used, positions = used_bones(gltf, key, target)
    nodes = gltf.doc['nodes']
    names = [node.get('name', '') for node in nodes]
    palette = {skin[original]: (index, original) for index, original in enumerate(used)}
    parent = {child: index for index, node in enumerate(nodes) for child in node.get('children', [])}
    animated = animated_nodes(gltf)

    def ancestry(node):
        while node in parent:
            node = parent[node]
            yield node

    def record(node, point, source):
        return {'position': np.round(point, 6).tolist(), 'joint': palette[node][0], 'source': source, 'bone': names[node]}

    result = {}
    for label, suffix in [('right', 'R'), ('left', 'L')]:
        slot = native['slots'].get(label)
        if slot and slot['bone'] < len(skin) and any(slot['position']):
            original = slot['bone']
            node = skin[original]
            point = (np.asarray(slot['position']) - [0, 0, base]) / height
            if names[node] != slot['node'] or np.linalg.norm(point - positions[original]) > .015:
                raise ValueError(f'{label} CASC socket and glTF bind pivot disagree')
            if node in palette:
                result[label] = record(node, point, 'native socket')
                continue
            rigid = node not in animated
            for ancestor in ancestry(node):
                if ancestor in palette:
                    if rigid:
                        result[label] = record(ancestor, point, 'native socket on rigid hand ancestor')
                    elif np.linalg.norm(point - positions[palette[ancestor][1]]) <= .13:
                        result[label] = record(ancestor, point, 'native bind socket on moving hand approximation')
                    break
                rigid = rigid and ancestor not in animated
            if label in result:
                continue
        hand = named_hand(names, ancestry, palette, suffix)
        if hand is not None:
            point = positions[palette[hand][1]]
            if (point[1] if label == 'left' else -point[1]) > 1e-4:
                result[label] = record(hand, point, 'hand bone bind pivot')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export_root', type=Path)
    parser.add_argument('--attachments', type=Path, default=MANIFEST,
                        help='Raw native attachments JSON, or an existing grip manifest containing them')
    parser.add_argument('--output', type=Path, default=MANIFEST)
    args = parser.parse_args()
    raw = json.loads(args.attachments.read_text(encoding='utf-8-sig'))
    attachments = raw['attachments'] if 'attachments' in raw else raw['models']
    profiles = json.loads((PUBLIC / 'replay3d-players/player-assets.json').read_text(encoding='utf8'))['profiles']
    models = {}
    skipped = {}
    for key, native in sorted(attachments.items()):
        try:
            if native['modelFileDataId'] != profiles[key]['modelFileDataId']:
                raise ValueError('the attachment source belongs to a different player model')
            source, = (args.export_root / key).rglob('*.gltf')
            mesh = PUBLIC / 'replay3d-players' / f'{key}.json'
            target = np.array(json.loads(mesh.read_text(encoding='utf8'))['positions'], dtype=np.float32).reshape(-1, 3)
            hands = grips(MOTION['Gltf'](source), key, target, native)
            if 'right' not in hands:
                raise ValueError('the existing palette does not identify a right-hand grip')
            models[key] = {**hands['right'], **({'left': hands['left']} if 'left' in hands else {})}
        except (OSError, ValueError, IndexError, KeyError) as error:
            skipped[key] = str(error)
    payload = {
        'source': 'Local Retail 12.1.7.71319 CASC player model M2/SKEL attachment IDs 1 and 2 via WoW MCP',
        'coordinates': 'Replay mesh normalized bind XYZ and packed O3M joint index. M2 sockets provide a point and bone without a separate rotation.',
        'models': models,
        'skipped': skipped,
        'attachments': attachments,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, indent=2) + '\n', encoding='utf8')
    print(f'{len(models)} right-hand and {sum("left" in model for model in models.values())} left-hand grips; {len(skipped)} omitted')


if __name__ == '__main__':
    main()

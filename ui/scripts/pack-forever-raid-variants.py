"""Pack confirmed Forever raid appearances that reuse an existing mesh.

Source files: icy-<NPC>.json (wowf NPC display rows), CreatureDisplayInfo.json
and CreatureModelData.json from lycheedev data sql --hotfix, and <FDID>.png
from asset export. Run merge-replay3d-catalogue.mjs afterwards.
"""
import argparse
import json
import runpy
from pathlib import Path

import numpy as np
from PIL import Image


def read(path):
    return json.loads(path.read_bytes())


def save(path, value):
    path.write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8')


def pack_spider_skin(path, output):
    # GiantSpider's only geometry pass is opaque. Its alpha is not a cutout
    # mask. Preserve the 2/256 UV inset of the original normalized mesh.
    with Image.open(path) as image:
        rgb = image.convert('RGB').resize((504, 504), Image.Resampling.LANCZOS)
    atlas = np.pad(np.asarray(rgb), ((4, 4), (4, 4), (0, 0)), mode='edge')
    Image.fromarray(atlas).save(output, 'WEBP', quality=91, method=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    parser.add_argument('--build', required=True)
    args = parser.parse_args()
    source, dest = args.source, args.destination
    portrait = runpy.run_path(str(Path(__file__).with_name('pack-classic-raid-models.py')))['render_model_portrait']

    def table(name):
        return {r['id']: r for r in read(source / f'{name}.json')['data']['rows']}

    displays, models = table('CreatureDisplayInfo'), table('CreatureModelData')
    for raid, base, height, entries in [
        ('barrow', '259902', 1.902806565, [('259902', 3489), ('271308', 3489)]),
        ('hyjal', '250077', 3.698081642, [('254472', 3345)]),
    ]:
        manifest_path = dest / f'{raid}-bosses.json'
        evidence_path = dest / f'{raid}-bosses.provenance.json'
        manifest, evidence = read(manifest_path), read(evidence_path)
        shared = manifest[base]
        original = evidence['npcs'][base]
        for npc, encounter in entries:
            record = read(source / f'icy-{npc}.json')
            appearance, = record['children']['npc_display']
            display = displays[appearance['display_id']]
            model = models[display['modelid']]
            if appearance['npc_id'] != int(npc) or model['filedataid'] != original['fileDataId']:
                raise ValueError(f'Unverified mesh for {npc}')
            skins = [n for n in display['texturevariationfiledataid'] if n]
            size = round(height * appearance['scale'] * display['creaturemodelscale'] * model['modelscale'], 3)
            entry = dict(mesh=shared['mesh'], texture=shared['texture'], size=size,
                         encounters=[encounter], portrait=shared['portrait'])
            if raid == 'barrow':
                skin, = skins
                if model['filedataid'] != 124166:
                    raise ValueError('Unexpected spider material')
                entry.update(texture=f'barrow-{npc}', portrait=f'barrow-{npc}-portrait')
                texture = dest / (entry['texture'] + '.webp')
                pack_spider_skin(source / f'{skin}.png', texture)
                portrait(dest / (entry['mesh'] + '.json'), texture, dest / (entry['portrait'] + '.webp'))
            elif display['id'] != original['displayId'] or skins != original['exportedTextureFileDataIds']:
                raise ValueError(f'Cannot share the skin for {npc}')
            if base == npc:
                entry['portraitFor'] = encounter
            manifest[npc] = entry
            evidence['npcs'][npc] = {
                **original, 'build': args.build, 'npcId': int(npc), 'name': record['entity']['name'],
                'npcDisplaySource': f'https://db.icy-veins.com/api/catalog/wowf/npc/{npc}',
                'displayId': display['id'], 'npcScale': appearance['scale'],
                'creatureDisplayScale': display['creaturemodelscale'], 'creatureModelScale': model['modelscale'],
                'packedHeightYards': size, 'mesh': entry['mesh'],
                'textureFileDataIds' if raid == 'barrow' else 'exportedTextureFileDataIds': skins,
            }
        save(manifest_path, manifest)
        save(evidence_path, evidence)


if __name__ == '__main__':
    main()

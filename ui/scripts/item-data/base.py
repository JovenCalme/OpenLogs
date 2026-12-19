"""Export the zhCN equipment labels from LycheeDev DB2 dumps via CSV.

Run at repository root. Input files are the JSON envelopes of
lycheedev data db2 --product GAME TABLE --locale zhCN --columns ...
The two ItemSparse projections share IDs and avoid the full table size limit.
"""
import argparse
import csv
import json
import re
from pathlib import Path

BUILDS = {'retail': '12.1.7.71423', 'forever': '1.60.1.71427'}
SLOTS = ('_ HEAD NECK SHOULDER BODY CHEST WAIST LEGS FEET WRIST HAND FINGER TRINKET WEAPON '
         'SHIELD RANGED CLOAK 2HWEAPON BAG TABARD ROBE WEAPONMAINHAND WEAPONOFFHAND HOLDABLE '
         'AMMO THROWN RANGEDRIGHT QUIVER RELIC PROFESSION_TOOL PROFESSION_GEAR').split()
BIND = {1:'ITEM_BIND_ON_PICKUP', 2:'ITEM_BIND_ON_EQUIP', 3:'ITEM_BIND_ON_USE', 4:'ITEM_BIND_QUEST',
        7:'ITEM_BIND_TO_ACCOUNT', 8:'ITEM_BIND_TO_BNETACCOUNT', 9:'ITEM_BIND_TO_ACCOUNT_UNTIL_EQUIP'}
FIELDS = {
    'Item': 'ID ClassID SubclassID',
    'ItemSparse': 'ID InventoryType Bonding Description_lang SocketType',
    'ItemSparseExtra': 'ID Display_lang AllowableClass ItemSet ItemDelay',
    'ChrClasses': 'ID Name_lang',
    'ItemSubClass': 'ClassID SubClassID VerboseName_lang DisplayName_lang',
    'GlobalStrings': 'BaseTag TagText_lang',
    'ItemSet': 'ID Name_lang ItemID',
}
PUBLIC = Path('ui/public')


def export_csv(game, folder, args):
    folder.mkdir(parents=True, exist_ok=True)
    for key, columns in FIELDS.items():
        source = args.extra if key in ('ItemSparseExtra', 'ChrClasses', 'ItemSet') else args.source
        table = key.removesuffix('Extra')
        envelope = json.loads((source / f'{game}-{table}.json').read_bytes())
        data = envelope['data']
        if not envelope['ok'] or data['truncated'] or data['coverage']['truncated']:
            raise ValueError(f'Incomplete DB2 input for {key}')
        fields = columns.split()
        with (folder / f'{key}.csv').open('w', encoding='utf-8-sig', newline='') as out:
            writer = csv.writer(out)
            writer.writerow(fields)
            for row in data['rows']:
                writer.writerow([json.dumps(row[k]) if isinstance(row[k], list) else row[k] for k in fields])


def clean(value):
    text = re.sub(r'\|(?:c[0-9a-fA-F]{8}|cn[\w_]+:|r)', '', value).strip()
    return text if re.search('[一-鿿]', text) and not re.search(r'[|$<>]', text) else ''


def pack(game, folder):
    def rows(table):
        with (folder / f'{table}.csv').open(encoding='utf-8-sig', newline='') as f:
            yield from csv.DictReader(f)

    catalogue = PUBLIC / 'game-data' / ('forever' if game == 'forever' else '') / 'items.json'
    table = json.loads(catalogue.read_bytes())
    names = dict(zip(table['ids'], table['names'], strict=True))
    strings = {r['BaseTag']: clean(r['TagText_lang']) for r in rows('GlobalStrings')}
    classes = {1 << (int(r['ID']) - 1): clean(r['Name_lang']) for r in rows('ChrClasses') if 0 < int(r['ID']) <= 32}
    types = {(r['ClassID'], r['SubClassID']): clean(r['VerboseName_lang']) or clean(r['DisplayName_lang']) for r in rows('ItemSubClass')}
    core = {int(r['ID']): (r['ClassID'], r['SubclassID']) for r in rows('Item')}
    extra = {int(r['ID']): r for r in rows('ItemSparseExtra')}
    sets = {}
    for r in rows('ItemSet'):
        name = clean(r['Name_lang'])
        if name:
            ids = dict.fromkeys(i for i in json.loads(r['ItemID']) if i)
            sets[int(r['ID'])] = dict(name=name, members=[[i, names.get(i) or extra.get(i, {}).get('Display_lang') or f'#{i}'] for i in ids])
    items = {}
    for r in rows('ItemSparse'):
        i, slot = int(r['ID']), int(r['InventoryType'])
        if not slot or i not in names or i not in extra:
            continue
        e = extra[i]
        mask = int(e['AllowableClass'])
        subtype = types.get(core.get(i))
        item = dict(
            slot=strings.get('INVTYPE_' + SLOTS[slot]) if slot < len(SLOTS) else None,
            type=subtype if subtype not in ('其它', '其他', '杂项') else None,
            bind=strings.get(BIND.get(int(r['Bonding']))),
            classes=[name for bit, name in classes.items() if mask & bit and name] if mask & sum(classes) != sum(classes) else None,
            speedMs=int(e['ItemDelay']) if core.get(i, ('',))[0] == '2' else None,
            setId=int(e['ItemSet']) if int(e['ItemSet']) in sets else None,
            sockets=sum(1 for socket in json.loads(r['SocketType']) if socket),
            flavor=clean(r['Description_lang']),
        )
        items[i] = {key: value for key, value in item.items() if value}
    used = {r.get('setId') for r in items.values()}
    out = dict(build=BUILDS[game], items=items, sets={k: v for k, v in sets.items() if k in used})
    path = PUBLIC / 'hover-data' / f'base-{game}.json'
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(game, len(items), len(out['sets']), items.get(271474 if game == 'retail' else 19019))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, default=Path('target/zh115-items'))
    parser.add_argument('--extra', type=Path, default=Path('target/zh116-items'))
    parser.add_argument('--csv', type=Path, default=Path('target/zh117/csv'))
    parser.add_argument('--from-csv', action='store_true')
    args = parser.parse_args()
    for game in BUILDS:
        folder = args.csv / game
        if not args.from_csv:
            export_csv(game, folder, args)
        pack(game, folder)

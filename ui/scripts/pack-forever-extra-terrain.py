"""Assemble official minimap assets using their native ADT locations and axes."""
import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageStat


TILE_YARDS = 1600 / 3
TILE_PX = 256


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def plan(tiles):
    coords = [(tile['a'], tile['b']) for tile in tiles]
    assert coords and len(set(coords)) == len(coords)
    a, b = zip(*coords)
    return min(a), min(b), max(a), max(b)


def pack(row, source, dest):
    assert len(row['verified']) == len(row['terrain'])
    inputs = {(tile['a'], tile['b']): tile for tile in row['terrain']}
    painted = []
    for tile in row['verified']:
        coord = tile['a'], tile['b']
        filename = f'{coord[0]}_{coord[1]}.png'
        original = source / str(row['id']) / filename
        alternate = source.parent / 'minimaps' / str(row['id']) / filename
        for candidate in (original, alternate):
            if not candidate.is_file():
                continue
            with Image.open(candidate) as texture:
                assert texture.format == 'PNG' and texture.width > 0 and texture.height > 0
                rgb = texture.convert('RGB')
                if max(ImageStat.Stat(rgb).stddev) < 2:
                    continue
                texture_data = tile
                if candidate == alternate:
                    texture_data = dict(tile, textureFileDataId=inputs[coord]['minimap'], kind='minimapTexture')
                painted.append((texture_data, rgb.resize((TILE_PX, TILE_PX), Image.Resampling.LANCZOS)))
                break
    min_a, min_b, max_a, max_b = plan([tile for tile, _ in painted])
    atlas = Image.new('RGB', ((max_a - min_a + 1) * TILE_PX, (max_b - min_b + 1) * TILE_PX), (42, 40, 37))
    for tile, image in painted:
        x, y = tile['a'] - min_a, tile['b'] - min_b
        atlas.paste(image, (x * TILE_PX, y * TILE_PX))
    stem = f'forever-{row["id"]}-terrain'
    image_path = dest / f'{stem}.webp'
    atlas.save(image_path, 'WEBP', quality=88, method=4)
    bounds = [(min_a - 32) * TILE_YARDS, (31 - max_b) * TILE_YARDS,
              (max_a - 31) * TILE_YARDS, (32 - min_b) * TILE_YARDS]
    entry = dict(instanceId=row['id'], name=row['name'], directory=dest.name, topDown=stem,
                 topDownBounds=[round(value, 6) for value in bounds], encounters=row['encounters'],
                 coverage='terrain')
    provenance = dict(**entry, product='wowf', locale='zhCN', build='1.60.1.71346', wdtFileDataId=row['fdid'],
                      projection='North-up. X is east. Y is north. Combat log X is north. Combat log Y is west.',
                      textureSize=list(atlas.size), nativeTiles=[tile for tile, _ in painted], totalWdtTiles=len(row['verified']),
                      maxAdtAnchorErrorYd=max(t['maxCoordinateErrorYd'] for t in row['verified']),
                      textureSha256=digest(image_path),
                      limitation='Native terrain minimap. Interiors, WMO floors, and alternative phases are not mapped. No matching encounter log provided.')
    return entry, provenance, atlas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('verified_tiles', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    rows = json.loads(args.verified_tiles.read_text(encoding='utf-8'))
    maps, provenance = [], []
    cols = 4
    sheet = Image.new('RGB', (cols * 350, ((len(rows) + cols - 1) // cols) * 325), (30, 30, 30))
    draw = ImageDraw.Draw(sheet)
    for i, row in enumerate(rows):
        entry, audit, atlas = pack(row, args.verified_tiles.parent / 'tiles', args.output)
        maps.append(entry)
        provenance.append(audit)
        atlas.thumbnail((340, 300))
        x, y = i % cols * 350, i // cols * 325
        draw.text((x + 5, y + 5), str(entry['instanceId']) + '  ' + audit['coverage'], fill='white')
        sheet.paste(atlas, (x + 5, y + 20))
        print(entry['instanceId'], entry['topDownBounds'], audit['textureSize'], len(audit['nativeTiles']))
    (args.output / 'terrain-maps.json').write_text(json.dumps({'maps': maps}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (args.output / 'terrain-provenance.json').write_text(json.dumps(provenance, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    sheet.save(args.verified_tiles.parent / 'preview.png')


if __name__ == '__main__':
    main()

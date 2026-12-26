"""Keep historical JSON line endings only when Git-normalized bytes match."""
import json
from pathlib import Path
import re
import sys


def preserve_lines(public, packs):
    index = json.loads((packs / 'index.json').read_bytes())['files']
    restored = 0
    for path in public.rglob('*.json'):
        key = path.relative_to(public).as_posix()
        if key not in index:
            continue
        pack, offset, length = index[key]
        if not re.fullmatch(r'[a-zA-Z0-9-]+\.pack', pack) or offset < 0 or not 0 <= length <= 64 * 1024 * 1024:
            raise ValueError(f'Invalid baseline index entry for {key}')
        current = path.read_bytes()
        with (packs / pack).open('rb') as stream:
            stream.seek(offset)
            previous = stream.read(length)
        if len(previous) != length:
            raise ValueError(f'Truncated baseline for {key}')
        if current != previous and current.replace(b'\r\n', b'\n') == previous.replace(b'\r\n', b'\n'):
            path.write_bytes(previous)
            restored += 1
    return restored


if __name__ == '__main__':
    count = preserve_lines(Path('ui/public'), Path(sys.argv[1]))
    print(f'Preserved line endings for {count} otherwise unchanged JSON assets.')

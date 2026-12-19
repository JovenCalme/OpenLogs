// Export item, talent and spell art from the installed client matching each table.
// From the repository root: node ui/scripts/extract-local-icons.cjs forever|retail
const fs = require('node:fs');
const path = require('node:path');
const { openClient } = require('./classic-client-casc.cjs');

async function main(game) {
  if (game !== 'retail' && game !== 'forever') throw new Error('Pass forever or retail');
  const { build, casc, listfile, tools } = await openClient(game);
  const BLP = require(path.join(tools, 'casc/blp'));
  const root = 'ui/public/game-data';
  const source = game === 'forever' ? path.join(root, game) : root;
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const manifest = read(path.join(root, 'manifest.json'));
  if ((game === 'forever' ? manifest.forever : manifest).build !== build.version) {
    throw new Error('Installed client does not match the game data export');
  }
  const names = new Set(['ability_meleedamage', 'spell_nature_earthquake']);
  for (const table of ['items', 'talent-layouts', 'spell-icons']) {
    const data = read(path.join(source, table + '.json'));
    for (const name of data.iconNames ?? data.names) names.add(name);
  }
  const png = path.join(source, 'spell-icons/index.json');
  const existing = game === 'forever' && fs.existsSync(png) ? read(png) : null;
  if (existing?.build === build.version) {
    for (const name of existing.names) {
      if (fs.existsSync(path.join(source, 'spell-icons', name + '.png'))) names.delete(name);
    }
  }
  const dir = path.join('target/local-icons', game);
  fs.mkdirSync(dir, { recursive: true });
  // Match icon_name_from_file, including the spaces in the original BLP paths.
  const ids = new Map();
  for (const [id, filename] of listfile.entries()) {
    if (!filename.startsWith('interface/icons/') || !filename.endsWith('.blp')) continue;
    const base = filename.slice('interface/icons/'.length, -4);
    const key = base.replaceAll(' ', '-');
    if (base === key || !ids.has(key)) ids.set(key, id);
  }
  const queue = [...names].sort();
  const entries = [], missing = [];
  const file = fs.openSync(path.join(dir, 'icons.rgba'), 'w');
  try {
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const name = queue.pop();
        if (!/^[a-z0-9_-]+$/.test(name)) throw new Error('Invalid icon name: ' + name);
        const id = /^\d+$/.test(name) ? Number(name) : ids.get(name);
        let image, pixels;
        try {
          if (!id) throw new Error('No file ID');
          image = new BLP(await casc.getFile(id));
          pixels = image.toUInt8Array();
          if (image.width !== image.height || !pixels.length || !pixels.some(Boolean)) throw new Error('Invalid texture');
        } catch (error) {
          missing.push({ name, id, error: error.message });
          continue;
        }
        if (fs.writeSync(file, pixels) !== pixels.length) throw new Error('Incomplete image write');
        entries.push({ name, id, size: image.width });
      }
    }));
  } finally {
    fs.closeSync(file);
  }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ build: build.version, entries, missing }));
  console.log(game, build.version, entries.length, 'icons extracted, missing:', missing.length, missing.slice(0, 4));
  if (!entries.length) throw new Error('No icons available');
}
main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });

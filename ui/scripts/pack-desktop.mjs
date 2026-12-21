import { createHash } from 'node:crypto';
import { closeSync, cpSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const core = join(dist, 'core');
const packs = join(dist, 'packs');
const groups = new Map();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Assign by stable path rather than byte offset: changing an early file never
// shifts the remaining files into different packs.
function packName(path) {
  const [root, part, category] = path.split('/');
  if (root === 'replay3d-classic-clients') {
    return [root, part, category, digest(path)[0]].join('-');
  }
  if (root === 'game-data') return root + '-' + (part.includes('.') ? 'base' : part);
  if (root === 'aura-spells' && category) return root + '-' + part;
  return root;
}

function collect(path) {
  for (const entry of readdirSync(join(dist, path), { withFileTypes: true })) {
    const key = path + '/' + entry.name;
    if (entry.isDirectory()) collect(key);
    else {
      const allowed = path === 'addons' ? /^addons\/Easylog-\d+\.\d+\.\d+\.zip$/ : /^[\w./-]+\.(json|webp|png|jpg|gz)$/;
      if (!entry.isFile() || !allowed.test(key)) throw Error('Unexpected desktop asset: ' + key);
      const name = packName(key) + '.pack';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(key);
    }
  }
}

// Vite creates a clean dist on each build. Only data files leave the embedded app.
const roots = readdirSync(dist);
mkdirSync(core);
mkdirSync(packs);
for (const name of roots.sort()) {
  if (['addons', 'game-data', 'aura-spells', 'forever-assets', 'hover-data', 'player-icons', 'spell-names-zh-CN'].includes(name) || name.startsWith('replay3d-')) {
    collect(name);
  } else {
    cpSync(join(dist, name), join(core, name), { recursive: true });
  }
}

const index = { schema: 1, files: {} };
if (groups.get('addons.pack')?.length !== 1) throw Error('Expected one bundled Easylog archive');
const manifest = { schema: 1, version, files: {} };
for (const name of [...groups.keys()].sort()) {
  const fd = openSync(join(packs, name), 'wx');
  const hash = createHash('sha256');
  let size = 0;
  try {
    for (const key of groups.get(name).sort()) {
      const bytes = readFileSync(join(dist, key));
      if (bytes.length > 64 * 1024 * 1024) throw Error('Resource too large: ' + key);
      index.files[key] = [name, size, bytes.length];
      writeFileSync(fd, bytes);
      hash.update(bytes);
      size += bytes.length;
    }
  } finally {
    closeSync(fd);
  }
  manifest.files[name] = { sha256: hash.digest('hex'), size };
}
const bytes = Buffer.from(JSON.stringify(index));
if (!index.files['game-data/manifest.json'] || bytes.length > 16 * 1024 * 1024) throw Error('Invalid asset index');
writeFileSync(join(packs, 'index.json'), bytes);
manifest.files['index.json'] = { sha256: digest(bytes), size: bytes.length };
writeFileSync(join(packs, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Packed ${Object.keys(index.files).length} files into ${groups.size} resource packs`);

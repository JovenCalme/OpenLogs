import { foreverBackdrops } from './forever-backdrops.mjs';
import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The web UI allows missing tables. A desktop release must include both games.
const dataDir = 'ui/public/game-data';
const manifest = JSON.parse(readFileSync(join(dataDir, 'manifest.json'), 'utf8'));
const talentSpellIds = JSON.parse(readFileSync('ui/src/components/auras/talentSpellIds.json', 'utf8'));
for (const game of ['retail', 'forever']) {
  const hover = file => JSON.parse(readFileSync(join('ui/public/hover-data', file), 'utf8'));
  const { entries, spells } = hover(`${game}.json`);
  deepStrictEqual(talentSpellIds[game], entries, 'Outdated talent spell lookup for ' + game);
  const effects = hover('effects-' + game + '.json');
  const scaling = hover('scaling-' + game + '.json');
  const bonuses = hover('bonus-' + game + '.json');
  const base = hover('base-' + game + '.json');
  if (![entries, spells, effects.items, effects.sets, effects.enchants, scaling.items, bonuses.bonus, bonuses.items, base.items, base.sets].every(table => Object.keys(table).length > 0)) {
    throw new Error(`Missing ${game} hover data`);
  }
  if (base.build !== scaling.build || base.build !== bonuses.build) throw new Error(`Mismatched ${game} client builds`);
  const retail = game === 'retail';
  const counts = retail ? manifest : manifest.forever;
  const read = file => JSON.parse(readFileSync(join(dataDir, retail ? '' : game, file), 'utf8'));
  for (const key of ['items', 'enchants', 'talentLayouts']) {
    const count = counts?.[key];
    if (!Number.isInteger(count) || count <= 0) throw new Error(`Missing ${game} ${key} in manifest`);
    if (key === 'talentLayouts') {
      if (Object.keys(read('talent-layouts.json').layouts).length !== count) {
        throw new Error(`Incomplete ${game} talent layouts`);
      }
    } else {
      const table = read(`${key}.json`);
      const columns = key === 'items' ? ['ids', 'names', 'icons', 'quality'] : ['ids', 'names', 'tiers'];
      if (columns.some(column => table[column]?.length !== count)) {
        throw new Error(`Incomplete ${game} ${key}`);
      }
    }
  }
}

const { forever } = JSON.parse(readFileSync('ui/src/components/replay/scene3dCatalogue.json', 'utf8'));
deepStrictEqual(forever.backdrops, foreverBackdrops(), 'Run node ui/scripts/merge-replay3d-catalogue.mjs');
for (const map of forever.maps) {
  const bounds = map.topDownBounds ?? map.bounds;
  if (!map.topDown || bounds?.length !== 4 || !bounds.every(Number.isFinite) || bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) {
    throw new Error('Missing Forever 2D calibration for ' + map.mesh);
  }
  const image = readFileSync(join('ui/public', map.directory ?? 'forever-assets/replay3d', map.topDown + '.webp'));
  if (image.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Invalid map image for ' + map.mesh);
}

const { version } = JSON.parse(readFileSync('ui/package.json', 'utf8'));
const { target_directory: targetDir } = JSON.parse(
  execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps', '--locked'], { encoding: 'utf8' }),
);

execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'tauri', '--', 'build', '--config', 'src-tauri/tauri.packs.json', '--bundles', 'nsis'], {
  stdio: 'inherit',
});

const installer = join(targetDir, 'release', 'bundle', 'nsis', `OpenLogs_${version}_x64-setup.exe`);
const destination = join('dist', `OpenLogs-${version}-zh-CN-x64-setup.exe`);
mkdirSync('dist', { recursive: true });
copyFileSync(installer, destination);
console.log(destination);

const packs = join(targetDir, 'release', 'packs');
copyFileSync(join(packs, 'manifest.json'), join('dist', `OpenLogs-${version}-packs.json`));
const previous = process.argv[2];
if (previous) {
  execFileSync(process.execPath, ['ui/scripts/build-incremental.mjs', previous, packs, join(targetDir, 'release', 'openlogs.exe'), 'dist'], {
    stdio: 'inherit',
  });
}

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Flat projections are not 3D scenes. Keep the large client extraction records
// out of the UI bundle, retaining only the occupied ADT tiles for sparse maps.
export function foreverBackdrops() {
  const dir = fileURLToPath(new URL('../public/replay3d-forever-extra/', import.meta.url));
  const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const entries = [];
  for (const file of readdirSync(dir).filter(name => name.endsWith('-maps.json')).sort()) {
    const audit = read(file.replace('-maps.json', '-provenance.json'));
    for (const map of read(file).maps) {
      const { instanceId, topDown, topDownBounds: bounds, coverage, encounters } = map;
      const source = audit.find(row => row.topDown === topDown);
      assert(source && source.instanceId === instanceId && source.product === 'wowf', topDown);
      assert.deepEqual(source.topDownBounds, bounds);
      assert(bounds.length === 4 && bounds.every(Number.isFinite) && bounds[0] < bounds[2] && bounds[1] < bounds[3], topDown);
      assert(map.directory === 'replay3d-forever-extra' && /^forever-[a-z0-9-]+$/.test(topDown), topDown);
      const image = readFileSync(join(dir, topDown + '.webp'));
      assert.equal(image.toString('ascii', 8, 12), 'WEBP');
      assert.equal(createHash('sha256').update(image).digest('hex'), source.textureSha256, topDown);
      const tiles = source.nativeTiles?.map(({ a, b }) => a * 64 + b);
      if (coverage === 'terrain') assert(tiles?.length, topDown);
      entries.push({ instanceId, topDown, bounds, coverage, encounters, ...(tiles && { tiles }) });
    }
  }
  const reports = JSON.parse(readFileSync(new URL('./forever-wcl-maps.json', import.meta.url), 'utf8'));
  for (const { instanceId, zone } of reports.entries) {
    assert(entries.some(row => row.instanceId === instanceId), 'Missing dungeon overview for ' + zone);
  }
  return entries;
}

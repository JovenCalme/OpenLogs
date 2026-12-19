import { foreverBackdrops } from './forever-backdrops.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const target = fileURLToPath(new URL('../src/components/replay/scene3dCatalogue.json', import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const catalogue = read(target);
const stem = /^[a-z0-9][a-z0-9-]*$/;

function assetFiles(entry) {
  if (entry.topDown) {
    const bounds = entry.topDownBounds ?? entry.bounds;
    assert(bounds?.length === 4 && bounds.every(Number.isFinite) && bounds[0] < bounds[2] && bounds[1] < bounds[3],
      'Invalid 2D projection for ' + entry.mesh);
  }
  const { directory = 'forever-assets/replay3d', mesh, texture, surface } = entry;
  assert(directory === 'forever-assets/replay3d' || stem.test(directory), `Invalid asset directory ${directory}`);
  for (const [name, ext] of [[mesh, 'json'], [texture, 'webp'], ...(surface ? [[surface, 'json']] : []), ...(entry.topDown ? [[entry.topDown, 'webp']] : [])]) {
    assert(typeof name === 'string' && stem.test(name), 'Invalid replay asset filename');
    assert(existsSync(join(publicDir, directory, `${name}.${ext}`)), `Missing ${directory}/${name}.${ext}`);
  }
}

for (const [game, directory, file] of [
  ['forever', 'replay3d-forever-bosses', 'forever-dungeon-boss-models.json'],
  ['forever', 'replay3d-forever-bosses', 'forever-summon-models.json'],
  ['forever', 'replay3d-forever-bosses', 'forever-add-models.json'],
  ['forever', 'replay3d-forever-bosses', 'forever-extra-boss-models.json'],
  ['forever', 'replay3d-forever-bosses', 'forever-pet-models.json'],
  ['forever', 'replay3d-forever-raid-bosses', 'barrow-bosses.json'],
  ['forever', 'replay3d-forever-raid-bosses', 'hyjal-bosses.json'],
  ['retail', 'replay3d-retail', 'abyss-boss-models.json'],
]) {
  const manifest = join(publicDir, directory, file);
  if (!existsSync(manifest)) continue;
  for (const [npcId, { mesh, texture, size, nameplateHeight, encounters, portrait, portraitFor, additive }] of Object.entries(read(manifest))) {
    assert(/^[1-9]\d*$/.test(npcId) && Number.isFinite(size) && size > 0, `Invalid model binding ${npcId}`);
    if (portrait) {
      assert(stem.test(portrait) && existsSync(join(publicDir, directory, `${portrait}.webp`)), `Missing portrait for ${npcId}`);
    }
    if (portraitFor !== undefined) assert(portrait && encounters?.includes(portraitFor), `Invalid primary portrait for ${npcId}`);
    const entry = { mesh, texture, size, nameplateHeight, encounters, directory, portrait, portraitFor, additive };
    assetFiles(entry);
    catalogue[game].bosses[npcId] = entry;
  }
}

// Shapeshift display IDs are not NPC IDs, so keep them out of the boss table.
const formsDirectory = 'replay3d-forever-bosses';
const forms = read(join(publicDir, formsDirectory, 'forever-druid-forms.json'));
catalogue.forever.forms = {};
for (const [displayId, { mesh, texture, size }] of Object.entries(forms)) {
  assert(Number.isFinite(size) && size > 0, 'Invalid druid form size');
  const entry = { mesh, texture, size, directory: formsDirectory };
  assetFiles(entry);
  catalogue.forever.forms[displayId] = entry;
}

const mapKey = (map) => JSON.stringify([map.instanceId, map.uiMapId, [...(map.encounters ?? [])].sort((a, b) => a - b), map.bounds]);
for (const [game, directory, file] of [
  ['forever', 'replay3d-extended-maps', 'dungeon-scene-maps.json'],
  ['forever', 'replay3d-forever-raids', 'raid-scene-maps.json'],
  ['retail', 'replay3d-retail', 'abyss-scene-maps.json'],
]) {
  const manifest = join(publicDir, directory, file);
  if (!existsSync(manifest)) continue;
  const previous = directory === 'replay3d-forever-raids'
    ? catalogue[game].maps.filter((map) => map.directory !== directory)
    : catalogue[game].maps;
  const entries = new Map(previous.map((map) => [mapKey(map), map]));
  for (const map of read(manifest).maps) {
    assert(map.directory === directory, `Unexpected scene pack ${map.directory}`);
    if (map.bounds) {
      const [west, south, east, north] = map.bounds;
      assert(map.bounds.length === 4 && map.bounds.every(Number.isFinite) && west < east && south < north, `Invalid bounds for ${map.mesh}`);
    }
    assetFiles(map);
    entries.set(mapKey(map), map);
  }
  catalogue[game].maps = [...entries.values()];
}

for (const { bosses, maps } of Object.values(catalogue)) {
  for (const entry of [...Object.values(bosses), ...maps]) assetFiles(entry);
}
catalogue.forever.backdrops = foreverBackdrops();
writeFileSync(target, `${JSON.stringify(catalogue, null, 2)}\n`);

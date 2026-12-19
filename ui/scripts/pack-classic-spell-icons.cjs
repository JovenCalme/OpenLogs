// Pack spell icons using each client's own SpellMisc and texture files.
// Usage: node ui/scripts/pack-classic-spell-icons.cjs <titan|pandaria> [combat-log ...]
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { openClassicClient } = require('./classic-client-casc.cjs');

const QUESTION_MARK = 134400;
const MELEE = 132223;
const CSV_VALUE = '(?:"(?:[^"]|"")*"|[^,"]*)';
const SPELL = new RegExp(`^(?:${CSV_VALUE},){9}(\\d+),`);
const SPELL_ABSORB = new RegExp(`^(?:${CSV_VALUE},){16}(\\d+),`);
const SWING_ABSORB = new RegExp(`^(?:${CSV_VALUE},){13}(\\d+),`);

async function addLogSpells(input, ids) {
  for await (const line of createInterface({ input: fs.createReadStream(input), crlfDelay: Infinity })) {
    const split = line.indexOf('  ');
    if (split < 0) continue;
    const event = line.slice(split + 2);
    if (!/^(?:SPELL_|RANGE_|DAMAGE_SHIELD|DAMAGE_SPLIT)/.test(event)) continue;
    const spell = SPELL.exec(event);
    if (spell) ids.add(Number(spell[1]));
    if (event.startsWith('SPELL_ABSORBED,')) {
      const absorb = (spell ? SPELL_ABSORB : SWING_ABSORB).exec(event);
      if (absorb) ids.add(Number(absorb[1]));
    }
  }
}

function readSpellIcons(game, build) {
  const product = game === 'titan' ? 'titan' : 'classic';
  const flags = [
    'data', 'db2', '--product', product, '--cdn=cn', '--locale', 'zhCN',
    '--build-key', build.build_key, '--cdn-key', build.cdn_key, 'SpellMisc',
    '--limit', '500000', '--columns', 'SpellID,DifficultyID,SpellIconFileDataID',
  ];
  const result = JSON.parse(execFileSync('cmd.exe', ['/d', '/s', '/c', `lycheedev ${flags.join(' ')}`],
    { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 }));
  if (!result.ok || result.data.truncated) throw new Error('Incomplete SpellMisc extraction');
  return result.data.rows;
}

async function main() {
  const [game, ...logs] = process.argv.slice(2);
  if (game !== 'titan' && game !== 'pandaria') throw new Error('Pass titan or pandaria');
  const root = 'ui/public/game-data/classic-clients';
  const raid = JSON.parse(fs.readFileSync(path.join(root, `${game}.json`), 'utf8'));
  const { casc, build, tools } = await openClassicClient(game);
  if (raid.build !== build.version) throw new Error('Raid data and CASC builds differ');
  const ids = new Set(Object.keys(raid.spells).map(Number));
  // Include pre-pull effects and every curated cooldown even when no cast was logged.
  const dataDir = path.resolve(__dirname, '../../crates/openlogs-gamedata/data');
  const preparation = JSON.parse(fs.readFileSync(path.join(dataDir, 'preparation.json'), 'utf8'))[game];
  const cooldowns = JSON.parse(fs.readFileSync(path.join(dataDir, game + '-cooldowns.json'), 'utf8'));
  for (const spell of Object.keys(preparation.auras)) ids.add(Number(spell));
  for (const entry of cooldowns.cooldowns) ids.add(entry.spell_id);
  for (const log of logs) await addLogSpells(log, ids);
  const iconIds = new Map();
  // Prefer the standard difficulty's visual, then the lowest known variant.
  for (const row of readSpellIcons(game, build)) {
    const { SpellID: spell, DifficultyID: difficulty, SpellIconFileDataID: icon } = row;
    // Titan logs also contain outdoor buffs, consumables and lower spell ranks.
    if (game === 'titan' && spell > 0) ids.add(spell);
    if (!Number.isInteger(icon) || icon <= 0 || !ids.has(spell)) continue;
    const old = iconIds.get(spell);
    if (!old || difficulty < old.difficulty) iconIds.set(spell, { icon, difficulty });
  }
  const textures = new Set([QUESTION_MARK, MELEE, ...[...iconIds.values()].map(({ icon }) => icon)]);
  const BLP = require(path.join(tools, 'casc/blp'));
  const directory = path.join(root, game, 'spell-icons');
  fs.mkdirSync(directory, { recursive: true });
  const exported = new Set();
  const failures = [];
  const queue = [...textures];
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let id; (id = queue.pop()) !== undefined;) {
      const file = path.join(directory, `${id}.png`);
      try {
        if (!fs.existsSync(file)) {
          const image = new BLP(await casc.getFile(id));
          await image.toPNG().writeToFile(file);
        }
        exported.add(id);
      } catch (error) {
        failures.push({ id, error: error.message });
      }
    }
  }));
  if (!exported.has(QUESTION_MARK) || !exported.has(MELEE)) throw new Error('Missing base client spell icons');
  const spells = Object.fromEntries([...iconIds].flatMap(([spell, { icon }]) => exported.has(icon) ? [[spell, icon]] : []));
  fs.writeFileSync(path.join(root, game, 'spell-icons.json'), JSON.stringify({
    build: build.version, unknown: QUESTION_MARK, melee: MELEE, spells,
  }));
  fs.mkdirSync('target/classic-spell-icons', { recursive: true });
  fs.writeFileSync(`target/classic-spell-icons/${game}.json`, JSON.stringify({
    build: build.version, observedOrCatalogued: ids.size, withIcon: Object.keys(spells).length,
    textures: exported.size, failures, missingSpells: [...ids].filter(id => spells[id] === undefined),
  }, null, 2));
  console.log(`${game} ${build.version}: ${Object.keys(spells).length}/${ids.size} spell IDs, ${exported.size} textures, ${failures.length} failed textures`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });

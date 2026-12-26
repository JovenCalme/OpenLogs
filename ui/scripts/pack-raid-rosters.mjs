/**
 * Run with a directory of LycheeDev DB2 exports, e.g. retail.Map.zhCN.json.
 * Use Map and DungeonEncounter in zhCN/enUS for retail and era (classic-era),
 * plus retail JournalInstance and JournalEncounter in zhCN. Export all rows.
 * Source clients for the initial catalog: retail 12.1.7.71586, classic-era 1.15.9.71313.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node scripts/pack-raid-rosters.mjs <DB2 export directory>');

function table(game, name, locale = 'zhCN') {
  const path = join(dir, `${game}.${name}.${locale}.json`);
  const { ok, data } = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  if (!ok || data.truncated || data.metadata.gap_summary?.encrypted_rows || !data.rows.length) {
    throw new Error(`Incomplete table: ${path}`);
  }
  return new Map(data.rows.map(row => [row.ID, row]));
}

function localized(game, tableName, field) {
  const rows = table(game, tableName);
  const english = table(game, tableName, 'enUS');
  for (const [id, row] of rows) {
    const en = english.get(id);
    if (!en || en.MapID !== row.MapID) throw new Error(`Mismatched ${game} ${tableName} #${id}`);
    row.names = { zh: row[field], en: en[field] };
  }
  return rows;
}

function rosters(game) {
  const maps = localized(game, 'Map', 'MapName_lang');
  const encounters = localized(game, 'DungeonEncounter', 'Name_lang');
  const order = new Map();
  if (game === 'retail') {
    const instances = table(game, 'JournalInstance');
    for (const entry of table(game, 'JournalEncounter').values()) {
      const boss = encounters.get(entry.DungeonEncounterID);
      // Exclude world bosses, subsidiary encounters and duplicate journal entries.
      if (boss && boss.MapID === instances.get(entry.JournalInstanceID)?.MapID) order.set(boss.ID, entry.OrderIndex);
    }
  }
  const raids = {};
  for (const map of maps.values()) {
    if (map.InstanceType !== 2) continue;
    const bosses = [...encounters.values()].filter(boss => boss.MapID === map.ID && (game === 'era' || order.has(boss.ID)));
    // Faction-specific alternatives do not form a single complete checklist. Use the log for these.
    if (!bosses.length || bosses.some(boss => boss.Faction >= 0)) continue;
    const position = boss => order.get(boss.ID) ?? boss.OrderIndex;
    bosses.sort((a, b) => position(a) - position(b) || a.ID - b.ID);
    raids[map.ID] = { ...map.names, bosses: bosses.map(boss => ({
      id: boss.ID, ...boss.names,
      // The Molten Core is an additional seasonal encounter in Molten Core.
      ...(game === 'era' && boss.ID === 3018 && { extra: true }),
    })) };
  }
  return raids;
}

const catalogs = { retail: rosters('retail'), classicEra: rosters('era') };
writeFileSync(new URL('../src/raidRosters.json', import.meta.url), JSON.stringify(catalogs) + '\n');

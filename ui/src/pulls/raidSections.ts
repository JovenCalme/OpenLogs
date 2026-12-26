import type { FightRow, LogView } from '../api/types';
import { classicRaidData } from '../classicRaidData';
import { FOREVER_RAID_ROSTERS } from '../foreverRaidRoster';
import { locale, t } from '../i18n/i18n';
import raidRosters from '../raidRosters.json';
import { type BossGroup, type CombatPullView, combatPulls, groupPulls, isGroupedBossPull } from './groupPulls';

interface RosterEntry {
  id: number;
  name: string;
  extra?: boolean;
}

export interface RaidSection {
  key: string;
  name: string;
  groupSize?: number;
  roster: RosterEntry[];
  recordedOnly: boolean;
  bosses: BossGroup[];
  combat: CombatPullView[];
  total: number;
  killed: number;
  extraKilled: number;
}

interface RaidDefinition {
  name: string;
  bosses: RosterEntry[];
}

type Localized = { zh: string; en: string };
const localized = ({ zh, en }: Localized) => locale === 'zh-CN' ? zh : en;
const rosterEntry = (boss: Localized & { id: number; extra?: boolean }): RosterEntry =>
  ({ id: boss.id, name: localized(boss), extra: boss.extra });

// Encounter IDs are only meaningful within one client. The icon data fallback may be retail for Classic Era.
function raidCatalog(log: LogView) {
  const game = log.game?.kind ?? log.dataGame;
  const maps = new Map<number, RaidDefinition>();
  if (game === 'retail' || game === 'classicEra') {
    for (const [id, map] of Object.entries(raidRosters[game])) {
      maps.set(Number(id), {
        name: localized(map),
        bosses: map.bosses.map(rosterEntry),
      });
    }
  } else {
    const classic = classicRaidData(game);
    if (classic?.maps) {
      for (const [id, map] of Object.entries(classic.maps)) {
        const bosses = map.encounterIds.filter(id => classic.encounters[id]).map(id => ({ id, name: classic.encounters[id].name }));
        maps.set(Number(id), { name: map.name, bosses });
      }
    }
  }
  const instances = new Map<number, number>();
  for (const [id, map] of maps) {
    for (const boss of map.bosses) instances.set(boss.id, id);
  }
  return { maps, instances };
}

// The index normally puts these in runs. Logs started mid-dungeon can have standalone pulls.
const dungeonDifficulties = new Set([1, 2, 8, 23, 24, 205]);

/** Partition before grouping by encounter and difficulty, so each raid owns its selection and totals. */
export function raidSections(log: LogView, hideAborted: boolean) {
  const { maps, instances } = raidCatalog(log);
  const mapId = (row: FightRow) => row.instanceId || instances.get(row.encounterId);
  const rows: FightRow[] = [];
  const other: FightRow[] = [];
  const zoneMaps = new Map<string, number | null>();
  for (const row of log.fights) {
    if (row.run || row.runIndex !== null) continue;
    if (!row.raid && (dungeonDifficulties.has(row.difficulty) || (!row.combat && !row.encounterId))) {
      other.push(row);
      continue;
    }
    rows.push(row);
    const id = mapId(row);
    if (!id || !row.zone) continue;
    // A zone name cannot disambiguate two different instances.
    if (!zoneMaps.has(row.zone)) zoneMaps.set(row.zone, id);
    else if (zoneMaps.get(row.zone) !== id) zoneMaps.set(row.zone, null);
  }

  const groups = new Map<string, { id?: number; rows: FightRow[] }>();
  for (const row of rows) {
    const id = mapId(row) || (row.zone && zoneMaps.get(row.zone)) || undefined;
    const key = row.raid ? `forever:${row.raid.kind}` : id ? `map:${id}` : row.zone ? `zone:${row.zone}` : 'unknown';
    if (key === 'unknown' && row.combat) {
      other.push(row);
      continue;
    }
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { id, rows: [row] });
  }

  const raids: RaidSection[] = [];
  for (const [key, { id, rows }] of groups) {
    const forever = rows[0].raid;
    const map = id ? maps.get(id) : undefined;
    const bosses = groupPulls(rows, hideAborted);
    const combat = combatPulls(rows, hideAborted);
    if (!bosses.length && (!combat.length || (!forever && !map))) {
      other.push(...rows);
      continue;
    }
    const zone = rows.find(row => row.zone)?.zone;
    const name = forever ? t(`raid.${forever.kind}`) : map?.name || zone || (id ? t('raid.instance', { id }) : t('pulls.raidBosses'));
    const sizes = new Set(rows.filter(isGroupedBossPull).map(row => row.groupSize).filter(Boolean));
    const groupSize = forever?.groupSize ?? (sizes.size === 1 ? [...sizes][0] : undefined);

    const roster = new Map<number, RosterEntry>();
    if (forever) {
      for (const boss of FOREVER_RAID_ROSTERS[forever.kind]) {
        roster.set(boss.id, rosterEntry(boss));
      }
    } else {
      for (const boss of map?.bosses ?? []) roster.set(boss.id, boss);
    }
    const recordedOnly = roster.size === 0;
    // Keep the log's own boss names for other clients, including encounters newer than the catalogue.
    for (const boss of bosses) {
      const entry = roster.get(boss.encounterId);
      if (!entry || !forever) roster.set(boss.encounterId, { ...entry, id: boss.encounterId, name: boss.name });
    }
    const kills = new Set(bosses.filter(boss => boss.killPull !== null).map(boss => boss.encounterId));
    const entries = [...roster.values()];
    const extraKilled = entries.filter(boss => boss.extra && kills.has(boss.id)).length;
    raids.push({
      key, name, groupSize, bosses, combat, roster: entries, recordedOnly,
      total: entries.filter(boss => !boss.extra).length, killed: kills.size - extraKilled, extraKilled,
    });
  }
  other.sort((a, b) => a.index - b.index);
  return { raids, otherBosses: groupPulls(other, hideAborted), otherCombat: combatPulls(other, hideAborted) };
}

import type { FightRow, LogView } from '../api/types';
import { classicRaidData } from '../classicRaidData';
import { FOREVER_RAID_ROSTERS } from '../foreverRaidRoster';
import { locale, localizeChinese, matchesTranslation, t } from '../i18n/i18n';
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

type Localized = { zh: string; en?: string };
type CatalogMap = Localized & { bosses: (Localized & { id: number; extra?: boolean })[] };
const HAN = /\p{Script=Han}/u;
const localized = ({ zh, en }: Localized, recorded?: string | null) => {
  if (locale === 'en-US') return recorded && !HAN.test(recorded) ? recorded : en || recorded || zh;
  return localizeChinese(recorded && HAN.test(recorded) ? recorded : zh || recorded || en || '');
};
const rosterEntry = (boss: Localized & { id: number; extra?: boolean }): RosterEntry =>
  ({ id: boss.id, name: localized(boss), extra: boss.extra });

// Encounter IDs are only meaningful within one client. The icon data fallback may be retail for Classic Era.
const retailMaps: Record<number, CatalogMap> = raidRosters.retail;
const eraMaps: Record<number, CatalogMap> = raidRosters.classicEra;

const foreverZones = ['raid.barrowDeeps', 'raid.hyjalSummit', 'raid.onyxiasLair'] as const;
const knownZones = new Map<string, CatalogMap>();
for (const map of [...Object.values(retailMaps), ...Object.values(eraMaps)]) {
  knownZones.set(map.zh, map);
  if (map.en) knownZones.set(map.en, map);
}

/** Recent logs only retain the zone text, not the map ID. */
export function zoneLabel(zone: string): string {
  const key = foreverZones.find(key => matchesTranslation(key, zone));
  if (key) return t(key);
  const map = knownZones.get(zone);
  return map ? localized(map, zone) : localizeChinese(zone);
}

function raidCatalog(game: LogView['dataGame'] | NonNullable<LogView['game']>['kind']) {
  const names = new Map<number, CatalogMap>();
  if (game === 'retail' || game === 'classicEra') {
    for (const [id, map] of Object.entries(raidRosters[game])) names.set(Number(id), map);
  } else {
    const classic = classicRaidData(game);
    if (classic?.maps) {
      for (const [id, map] of Object.entries(classic.maps)) {
        const mapId = Number(id);
        const shared = [eraMaps[mapId], retailMaps[mapId]].filter(candidate => candidate?.zh === map.name);
        const sharedBosses = shared.flatMap(candidate => candidate.bosses);
        const bosses = map.encounterIds.flatMap(id => {
          const zh = classic.encounters[id]?.name;
          if (!zh) return [];
          const en = sharedBosses.find(boss => boss.id === id && boss.zh === zh)?.en;
          return [{ id, zh, en }];
        });
        names.set(mapId, { zh: map.name, en: shared[0]?.en, bosses });
      }
    }
  }
  const instances = new Map<number, number>();
  for (const [id, map] of names) {
    for (const boss of map.bosses) instances.set(boss.id, id);
  }
  return { instances, names };
}

function nameForEncounter(row: Pick<FightRow, 'name' | 'encounterId' | 'instanceId' | 'raid'>, catalog: ReturnType<typeof raidCatalog>) {
  const definitions = row.raid ? FOREVER_RAID_ROSTERS[row.raid.kind]
    : catalog.names.get(row.instanceId || catalog.instances.get(row.encounterId) || 0)?.bosses;
  const boss = definitions?.find(boss => boss.id === row.encounterId);
  return boss ? localized(boss, row.name) : row.name;
}

/** Localized display name for a recorded encounter. Keep IDs and the recorded name for lookups. */
export function encounterLabel(log: Pick<LogView, 'game' | 'dataGame'>, row: Pick<FightRow, 'name' | 'encounterId' | 'instanceId' | 'raid'>) {
  return nameForEncounter(row, raidCatalog(log.game?.kind ?? log.dataGame));
}

export function localizedBossRows(log: LogView, rows: readonly FightRow[]): FightRow[] {
  const catalog = raidCatalog(log.game?.kind ?? log.dataGame);
  return rows.map(row => ({ ...row, name: nameForEncounter(row, catalog) }));
}

// The index normally puts these in runs. Logs started mid-dungeon can have standalone pulls.
const dungeonDifficulties = new Set([1, 2, 8, 23, 24, 205]);

/** Partition before grouping by encounter and difficulty, so each raid owns its selection and totals. */
export function raidSections(log: LogView, hideAborted: boolean) {
  const catalog = raidCatalog(log.game?.kind ?? log.dataGame);
  const { instances, names } = catalog;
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
    const map = id ? names.get(id) : undefined;
    const bosses = groupPulls(rows.map(row => ({ ...row, name: nameForEncounter(row, catalog) })), hideAborted);
    const combat = combatPulls(rows, hideAborted);
    if (!bosses.length && (!combat.length || (!forever && !map))) {
      other.push(...rows);
      continue;
    }
    const zone = rows.find(row => row.zone)?.zone;
    const name = forever ? t(`raid.${forever.kind}`) : map
      ? localized(map, locale === 'en-US' && !map.en && HAN.test(map.zh) ? zone : undefined)
      : zone || (id ? t('raid.instance', { id }) : t('pulls.raidBosses'));
    const sizes = new Set(rows.filter(isGroupedBossPull).map(row => row.groupSize).filter(Boolean));
    const groupSize = forever?.groupSize ?? (sizes.size === 1 ? [...sizes][0] : undefined);

    const roster = new Map<number, RosterEntry>();
    if (forever) {
      for (const boss of FOREVER_RAID_ROSTERS[forever.kind]) {
        roster.set(boss.id, rosterEntry(boss));
      }
    } else {
      for (const boss of map?.bosses ?? []) roster.set(boss.id, rosterEntry(boss));
    }
    const recordedOnly = roster.size === 0;
    // Keep observed encounters outside the catalogue and prefer the recorded variant in the selected language.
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
  return { raids, otherBosses: groupPulls(other.map(row => ({ ...row, name: nameForEncounter(row, catalog) })), hideAborted),
    otherCombat: combatPulls(other, hideAborted) };
}

import { encounterLabel, zoneLabel } from '../../pulls/raidSections';
import type { FightRow, LogView, PullSet, RunInfo } from '../../api/types';
import { formatClock, formatDateTime, formatDuration, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { difficultyName, isCombatPull, pullStatus, runProgress } from '../../pulls/groupPulls';

export interface MetaItem {
  text: string;
  kind: 'difficulty' | 'duration' | 'players' | 'date' | 'zone' | 'health' | 'result' | 'details';
  mono: boolean;
  /** Plain text after a mono `text`, in the same item. */
  suffix?: string;
}

const fact = (kind: MetaItem['kind'], text: string | null): MetaItem | null => (text ? { kind, text, mono: false } : null);

/** A boss pull's difficulty; a combat pull says what it is instead. */
export function pullKind(row: FightRow): string {
  return isCombatPull(row) ? t('fight.combatPull') : difficultyName(row);
}

/**
 * The facts after the result chip, one item each (`Heroic · 7:58 · 23 players · Oct 7, 2026 · 19:03 ·
 * The Venomous Abyss`, a combat pull's `Combat pull · 0:28 · …`); a wipe adds the boss HP at its end.
 */
export function fightMeta(row: FightRow): MetaItem[] {
  const duration: MetaItem = { kind: 'duration', text: formatDuration(row.durationMs), mono: true };
  const items = row.run
    ? [duration, ...runFacts(row, row.run)]
    : [
        fact('difficulty', pullKind(row)),
        duration,
        fact('players', t('fight.players', { count: row.playerCount })),
        fact('date', formatDateTime(row.startUnixMs)),
        fact('zone', row.zone && zoneLabel(row.zone)),
        row.bossHpPercent !== null && row.outcome !== 'kill' ? fact('health', t('fight.bossHp', { percent: formatPercent(row.bossHpPercent) })) : null,
      ];
  return items.filter((item): item is MetaItem => item !== null);
}

/** A Mythic+ run: timer and bosses only from the dungeon data, never from the log alone. A dungeon visit: its killed bosses. */
function runFacts(row: FightRow, run: RunInfo): (MetaItem | null)[] {
  const common = [fact('players', t('fight.players', { count: row.playerCount })), fact('date', formatDateTime(row.startUnixMs))];
  const key = run.key;
  if (key === null) return [...common, fact('details', t('runs.bossesKilled', { count: run.killedBosses }))];
  return [
    ...common,
    // An abandoned key logs 0; that is no time worth showing.
    key.totalTimeMs ? fact('duration', t('runs.loggedTime', { time: formatDuration(key.totalTimeMs) })) : null,
    ...runProgress(key).map((part) => fact('details', part)),
    key.affixIds.length > 0 ? fact('details', t('runs.affixes', { ids: key.affixIds.join(', ') })) : null,
  ];
}

export interface SetIdentity {
  name: string;
  difficulty: string;
  wipes: number;
  kills: number;
  incomplete: number;
  durationMs: number;
  startUnixMs: number;
  endUnixMs: number;
}

/** A set's boss and results. Unfinished and aborted pulls have their own count. */
export function setIdentity(log: LogView, set: PullSet): SetIdentity {
  const rows = log.fights.filter((fight) => set.fights.includes(fight.index));
  const kills = rows.filter((row) => row.outcome === 'kill').length;
  const wipes = rows.filter((row) => pullStatus(row) === 'wipe').length;
  return {
    name: encounterLabel(log, rows[0]),
    difficulty: difficultyName(rows[0]),
    wipes,
    kills,
    incomplete: rows.length - wipes - kills,
    durationMs: rows.reduce((sum, row) => sum + row.durationMs, 0),
    startUnixMs: Math.min(...rows.map((row) => row.startUnixMs)),
    endUnixMs: Math.max(...rows.map((row) => row.startUnixMs + row.durationMs)),
  };
}

/** `Heroic · 9 wipes, 1 kill · 25:44 summed · 96 players · 12:43 – 14:33`; no players while the set loads. */
export function setMeta(set: SetIdentity, players: number | null): MetaItem[] {
  const results = t('fight.setResults', { wipes: t('fight.setWipes', { count: set.wipes }), kills: t('fight.setKills', { count: set.kills }) });
  const items = [
    fact('difficulty', set.difficulty),
    fact('result', results),
    set.incomplete > 0 ? fact('result', t('fight.setIncomplete', { count: set.incomplete })) : null,
    { kind: 'duration', text: formatDuration(set.durationMs), mono: true, suffix: t('fight.summed') },
    players === null ? null : fact('players', t('fight.players', { count: players })),
    fact('date', t('fight.timeSpan', { from: formatClock(set.startUnixMs), to: formatClock(set.endUnixMs) })),
  ];
  return items.filter((item): item is MetaItem => item !== null);
}

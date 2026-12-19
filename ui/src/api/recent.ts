import { isCombatPull } from '../pulls/groupPulls';
import type { Database } from './db';
import type { DirectoryLog } from './logDirectories';
import type { LogHandle, LogSource } from './logSource';
import type { Game, LogDirectoryGame, LogView } from './types';

const MAX_RECENT = 12;

/** An opened or discovered log as stored; the handle exists only in Chromium browsers. */
export interface RecentRecord {
  id: string;
  fileName: string;
  sizeBytes: number;
  zone: string | null;
  startUnixMs: number | null;
  pullCount: number | null;
  /** When this log first entered the recent list. Reopening it preserves that position. */
  openedAtUnixMs: number;
  handle?: LogHandle;
  game?: Game | null;
  directoryGame?: LogDirectoryGame;
  lastModified?: number;
}

const recentOrder = (a: RecentRecord, b: RecentRecord) => b.openedAtUnixMs - a.openedAtUnixMs || a.id.localeCompare(b.id);

/** Most recently added first, with a stable order for tied legacy timestamps. */
export async function recentRecords(db: Database): Promise<RecentRecord[]> {
  const records = await db.all<RecentRecord>('recent');
  return records.sort(recentOrder);
}

async function sameLog(a: RecentRecord, b: RecentRecord): Promise<boolean> {
  if (a.id === b.id) return true;
  if (a.fileName !== b.fileName || (!a.directoryGame && !b.directoryGame)) return false;
  if (a.handle?.kind === 'desktop-log' && b.handle?.kind === 'desktop-log') {
    return a.handle.id === b.handle.id && a.handle.game === b.handle.game;
  }
  // Reselecting the same folder in the desktop picker replaces an older WebView handle.
  if (a.handle && b.handle && (a.handle.kind === 'desktop-log' || b.handle.kind === 'desktop-log')) {
    const other = a.handle.kind === 'desktop-log' ? b : a;
    const native = a.handle.kind === 'desktop-log' ? a : b;
    const game = other.directoryGame ?? other.game?.kind;
    return game === native.directoryGame && a.sizeBytes === b.sizeBytes
      && a.lastModified !== undefined && a.lastModified === b.lastModified;
  }
  if (a.handle && b.handle && a.handle.kind !== 'desktop-log' && b.handle.kind !== 'desktop-log') {
    try {
      if (typeof a.handle.isSameEntry === 'function') return await a.handle.isSameEntry(b.handle);
    } catch {
      // An inaccessible handle is not enough to merge two files.
    }
    return false;
  }
  if ((a.directoryGame && b.directoryGame) || a.sizeBytes !== b.sizeBytes) return false;
  const aGame = a.game?.kind ?? a.directoryGame;
  const bGame = b.game?.kind ?? b.directoryGame;
  if (aGame && bGame && aGame !== bGame) return false;
  if (a.lastModified !== undefined && b.lastModified !== undefined) return a.lastModified === b.lastModified;
  // Older manual imports may have no handle or mtime. A timestamped WoW filename also identifies the session.
  return Boolean(aGame && aGame === bGame && (
    (a.startUnixMs !== null && a.startUnixMs === b.startUnixMs) || /^WoWCombatLog-\d{6}_\d{6}\.txt$/i.test(a.fileName)
  ));
}

function combine(older: RecentRecord, observed: RecentRecord): RecentRecord {
  const summary = observed.pullCount === null ? older : observed;
  return {
    ...summary,
    sizeBytes: (observed.lastModified ?? 0) >= (older.lastModified ?? 0) ? observed.sizeBytes : older.sizeBytes,
    openedAtUnixMs: older.openedAtUnixMs,
    handle: older.handle?.kind === 'desktop-log' && observed.handle?.kind !== 'desktop-log'
      ? older.handle : observed.handle ?? older.handle,
    directoryGame: observed.directoryGame ?? older.directoryGame,
    lastModified: Math.max(observed.lastModified ?? 0, older.lastModified ?? 0) || undefined,
  };
}

/** Keep the active or oldest ID and merge the file information into the original list position. */
async function mergeRecord(
  db: Database, saved: RecentRecord[], observed: RecentRecord, preferredId: string | undefined,
  alreadySaved = false, forgotten = () => false,
): Promise<void> {
  const sameNames = saved.filter((record) => record.fileName === observed.fileName || record.id === observed.id);
  const matches = (await Promise.all(sameNames.map(async (record) => await sameLog(record, observed) ? record : null)))
    .filter((record) => record !== null).sort((a, b) => -recentOrder(a, b));
  if (forgotten()) return;
  if (matches.length === 0) {
    if (!alreadySaved) await db.put('recent', observed);
    saved.push(observed);
    return;
  }

  const oldest = matches[0];
  const id = preferredId && (preferredId === observed.id || matches.some((record) => record.id === preferredId)) ? preferredId : oldest.id;
  const merged = { ...combine(matches.reduce(combine), observed), id };
  await db.put('recent', merged);
  for (const record of matches) saved.splice(saved.indexOf(record), 1);
  const aliases = new Set(matches.map((record) => record.id));
  if (alreadySaved) aliases.add(observed.id);
  aliases.delete(id);
  for (const alias of aliases) await db.delete('recent', alias);
  saved.push(merged);
}

export async function mergeRecentDuplicates(db: Database, activeId?: string): Promise<RecentRecord[]> {
  const saved: RecentRecord[] = [];
  // Visit previously listed entries oldest first so the kept record retains the original position.
  for (const record of (await recentRecords(db)).reverse()) await mergeRecord(db, saved, record, activeId, true);
  return saved.sort(recentOrder);
}

export async function rememberDirectoryLogs(db: Database, files: DirectoryLog[], now: () => number, activeId?: string): Promise<void> {
  const saved = await mergeRecentDuplicates(db, activeId);
  const ordered = files.toSorted((a, b) => a.lastModified - b.lastModified || b.id.localeCompare(a.id));
  const firstListedAt = Math.max(now() - ordered.length + 1, (saved[0]?.openedAtUnixMs ?? -1) + 1);
  for (const [index, file] of ordered.entries()) {
    await mergeRecord(db, saved, { ...file, zone: null, startUnixMs: null, pullCount: null, openedAtUnixMs: firstListedAt + index }, activeId);
  }
}

export async function rememberLog(
  db: Database,
  source: LogSource,
  view: LogView,
  openedAtUnixMs: number,
  forgotten: () => boolean,
): Promise<void> {
  const records = await recentRecords(db);
  await mergeRecord(db, records, {
    id: source.id,
    fileName: source.name,
    sizeBytes: source.size,
    zone: view.zone,
    startUnixMs: view.startUnixMs,
    // Boss pulls only: a run is no pull, and combat pulls stay out of the count.
    pullCount: view.fights.filter((fight) => fight.run === null && !isCombatPull(fight)).length,
    openedAtUnixMs,
    handle: source.handle,
    game: view.game,
    directoryGame: source.directoryGame,
    lastModified: source.lastModified,
  }, source.id, false, forgotten);
  if (forgotten()) return;
  for (const stale of records.filter((record) => !record.directoryGame).sort(recentOrder).slice(MAX_RECENT)) await db.delete('recent', stale.id);
}

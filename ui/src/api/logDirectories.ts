import { t } from '../i18n/i18n';
import { browserDatabase } from './db';
import { desktopFoldersAvailable, desktopLogs, type DesktopFolder } from './desktopLogs';
import { fileMissing, type LogHandle } from './logSource';
import type { LogDirectoryGame } from './types';

export const LOG_DIRECTORY_GAMES = ['retail', 'forever', 'titan', 'pandaria'] as const satisfies readonly LogDirectoryGame[];

interface LogDirectory extends FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<FileSystemHandle>;
  requestPermission(options: { mode: 'read' }): Promise<PermissionState>;
}

interface DirectoryPickerWindow {
  showDirectoryPicker?(options: { id: string; mode: 'read'; startIn?: LogDirectory }): Promise<LogDirectory>;
}

export interface DirectorySetting {
  game: LogDirectoryGame;
  handle: LogDirectory | DesktopFolder;
  id: string;
}

export type LogDirectories = Partial<Record<LogDirectoryGame, DirectorySetting>>;

export interface DirectoryLog {
  id: string;
  fileName: string;
  sizeBytes: number;
  lastModified: number;
  handle: LogHandle;
  directoryGame: LogDirectoryGame;
}

export function canChooseLogDirectory(): boolean {
  return desktopFoldersAvailable() || typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

export async function readLogDirectories(): Promise<LogDirectories> {
  const settings = await browserDatabase.all<DirectorySetting>('log-directories');
  return Object.fromEntries(settings.map((setting) => [setting.game, setting]));
}

export async function chooseLogDirectory(game: LogDirectoryGame, previous?: DirectorySetting): Promise<DirectorySetting | null> {
  if (desktopFoldersAvailable()) {
    const selected = await desktopLogs.choose(game);
    if (!selected) return null;
    const setting: DirectorySetting = { game, id: selected.id, handle: { kind: 'desktop-folder', name: selected.name } };
    await browserDatabase.put('log-directories', setting);
    return setting;
  }
  const prior = previous?.handle.kind === 'desktop-folder' ? undefined : previous?.handle;
  const picker = window as DirectoryPickerWindow;
  try {
    const handle = await picker.showDirectoryPicker?.({ id: `openlogs-${game}`, mode: 'read', startIn: prior });
    if (!handle) return null;
    const id = previous && prior && await handle.isSameEntry(prior) ? previous.id : crypto.randomUUID();
    const setting = { game, handle, id };
    await browserDatabase.put('log-directories', setting);
    return setting;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function clearLogDirectory(game: LogDirectoryGame, previous?: DirectorySetting): Promise<void> {
  if (previous?.handle.kind === 'desktop-folder') await desktopLogs.clear(game, previous.id);
  return browserDatabase.delete('log-directories', game);
}

export async function scanLogDirectory({ game, handle: directory, id }: DirectorySetting): Promise<DirectoryLog[]> {
  if (directory.kind === 'desktop-folder') {
    const files = await desktopLogs.scan(game, id);
    return files.map(({ name, size, lastModified }) => ({
      id: `${game}:${id}:${name}`, fileName: name, sizeBytes: size, lastModified, directoryGame: game,
      handle: { kind: 'desktop-log', game, id, name },
    }));
  }
  if (await directory.requestPermission({ mode: 'read' }) !== 'granted') throw t('error.permissionDenied');

  const logs: DirectoryLog[] = [];
  for await (const entry of directory.values()) {
    if (entry.kind !== 'file' || !/^WoWCombatLog(?:-.*)?\.txt$/i.test(entry.name)) continue;
    const handle = entry as FileSystemFileHandle;
    let file: File;
    try {
      file = await handle.getFile();
    } catch (err) {
      // Rotation may remove a log between directory enumeration and reading its metadata.
      if (fileMissing(err)) continue;
      throw err;
    }
    if (file.size === 0) continue;
    logs.push({ id: `${game}:${id}:${file.name}`, fileName: file.name, handle, directoryGame: game, sizeBytes: file.size, lastModified: file.lastModified });
  }
  return logs;
}

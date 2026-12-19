import { t } from '../i18n/i18n';
import type { LogSource } from './logSource';
import type { LogDirectoryGame } from './types';

// IndexedDB stores a reference to a native grant, never a path to read.
export type DesktopFolder = { kind: 'desktop-folder'; name: string };
export type DesktopFile = { kind: 'desktop-log'; game: LogDirectoryGame; id: string; name: string };
type Metadata = { name: string; size: number; lastModified: number };
type Bridge = { invoke<T>(command: string, args: Record<string, unknown>): Promise<T> };

function bridge() {
  return (window as Window & { __TAURI_INTERNALS__?: Bridge }).__TAURI_INTERNALS__;
}

export function desktopFoldersAvailable() {
  return typeof bridge()?.invoke === 'function' && navigator.userAgent.includes('Windows');
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const api = bridge();
  if (!api) throw t('error.chooseAgain');
  try {
    return await api.invoke<T>(command, args);
  } catch (err) {
    if (err === 'folder_unavailable' || (err === 'not_found' && command === 'log_folder_scan')) throw t('logDirectories.reselect');
    if (err === 'storage') throw t('logDirectories.storage');
    if (err === 'dialog' || err === 'busy') throw t('logDirectories.dialog');
    if (err === 'not_found') throw new DOMException(t('error.fileGone'), 'NotFoundError');
    if (err === 'permission_denied') throw t('error.permissionDenied');
    throw err;
  }
}

export const desktopLogs = {
  choose: (game: LogDirectoryGame) => call<{ id: string; name: string } | null>('log_folder_choose', { game }),
  scan: (game: LogDirectoryGame, id: string) => call<Metadata[]>('log_folder_scan', { game, id }),
  clear: (game: LogDirectoryGame, id: string) => call<void>('log_folder_clear', { game, id }),
  stat: ({ game, id, name }: DesktopFile) => call<Metadata>('log_folder_stat', { game, id, name }),
};

// An individual encounter can be much larger than an index chunk.
const BLOCK = 8 * 1024 * 1024;

export async function desktopSource(handle: DesktopFile, logId?: string): Promise<LogSource> {
  const { name, game, id } = handle;
  const initial = await desktopLogs.stat(handle);
  const source: LogSource = {
    id: logId ?? `${game}:${id}:${name}`, name, handle, directoryGame: game,
    size: initial.size, lastModified: initial.lastModified,
    async refresh() {
      const next = await desktopLogs.stat(handle);
      const grew = next.size > source.size;
      source.size = next.size;
      source.lastModified = next.lastModified;
      return grew;
    },
    async read(offset, length) {
      const result = length > BLOCK ? new Uint8Array(length) : undefined;
      for (let done = 0; done < length;) {
        const count = Math.min(BLOCK, length - done);
        const bytes = new Uint8Array(await call<ArrayBuffer>('log_folder_read', {
          game, id, name, offset: offset + done, length: count,
        }));
        if (bytes.length !== count) throw t('error.changedOnDisk');
        if (!result) return bytes;
        result.set(bytes, done);
        done += count;
      }
      return result ?? new Uint8Array();
    },
  };
  return source;
}

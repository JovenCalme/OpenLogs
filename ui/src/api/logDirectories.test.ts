import { describe, expect, it, vi } from 'vitest';
import { type DirectorySetting, scanLogDirectory } from './logDirectories';

function entry(name: string, lastModified: number, contents = 'log'): FileSystemFileHandle {
  return { name, kind: 'file', getFile: async () => new File([contents], name, { lastModified }) } as FileSystemFileHandle;
}

function directory(entries: FileSystemHandle[], permission: PermissionState = 'granted'): DirectorySetting {
  const handle = {
    name: 'Logs',
    requestPermission: vi.fn(async () => permission),
    async *values() { yield* entries; },
  } as unknown as DirectorySetting['handle'];
  return { game: 'forever', id: 'saved-folder', handle };
}

describe('combat logs from a configured folder', () => {
  it('includes all combat sessions and skips empty files, other logs and subdirectories', async () => {
    const setting = directory([
      entry('WoWCombatLog-123126_235900.txt', 2),
      entry('WoWChatLog.txt', 10),
      entry('WoWCombatLog-123126_235959.txt', 12, ''),
      { name: 'WoWCombatLog.txt', kind: 'directory' } as FileSystemHandle,
      entry('WoWCombatLog-010127_000000.TXT', 4),
    ]);
    const found = await scanLogDirectory(setting);
    expect(found.map((log) => [log.fileName, log.lastModified])).toEqual([
      ['WoWCombatLog-123126_235900.txt', 2], ['WoWCombatLog-010127_000000.TXT', 4],
    ]);
    expect(found[1]).toMatchObject({ id: 'forever:saved-folder:WoWCombatLog-010127_000000.TXT', directoryGame: 'forever', sizeBytes: 3 });
    expect('requestPermission' in setting.handle && setting.handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
  });

  it('handles an empty folder and access denied separately', async () => {
    await expect(scanLogDirectory(directory([entry('WoWChatLog.txt', 1)]))).resolves.toEqual([]);
    await expect(scanLogDirectory(directory([], 'denied'))).rejects.toBeTypeOf('string');
  });
});

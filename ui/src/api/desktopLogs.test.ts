import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserDatabase } from './db';
import { chooseLogDirectory, clearLogDirectory, scanLogDirectory } from './logDirectories';
import { fileGone, reopenHandle } from './logSource';

const invoke = vi.fn();
const game = 'forever';
const id = 'grant-id';
const name = 'WoWCombatLog-121426_211408.txt';
const ref = { kind: 'desktop-log', game, id, name } as const;
const meta = { name, size: 100, lastModified: 5 };

describe('Windows desktop log folders', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke: invoke.mockReset() });
    vi.stubGlobal('showDirectoryPicker', vi.fn(() => { throw new Error('WebView picker blocked'); }));
    vi.spyOn(browserDatabase, 'put').mockResolvedValue(undefined);
    vi.spyOn(browserDatabase, 'delete').mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('chooses, persists, scans and clears through native commands without a browser picker', async () => {
    const path = 'C:\\Program Files\\魔兽世界\\_forever_\\Logs';
    invoke.mockResolvedValueOnce({ id, name: path }).mockResolvedValueOnce([meta]).mockResolvedValueOnce(undefined);
    const directory = await chooseLogDirectory(game);
    expect(browserDatabase.put).toHaveBeenCalledWith('log-directories', { game, id, handle: { kind: 'desktop-folder', name: path } });
    const [file] = await scanLogDirectory(structuredClone(directory!));
    expect(file).toMatchObject({ fileName: name, handle: ref, sizeBytes: 100, directoryGame: game });
    await clearLogDirectory(game, directory!);
    expect(invoke.mock.calls).toEqual([
      ['log_folder_choose', { game }], ['log_folder_scan', { game, id }], ['log_folder_clear', { game, id }],
    ]);
    expect(browserDatabase.delete).toHaveBeenCalledWith('log-directories', game);
  });

  it('keeps existing settings on cancellation', async () => {
    invoke.mockResolvedValueOnce(null);
    expect(await chooseLogDirectory(game)).toBeNull();
    expect(browserDatabase.put).not.toHaveBeenCalled();
  });

  it('reopens the persisted reference, splits large reads and follows growth', async () => {
    const block = 8 << 20;
    invoke.mockResolvedValueOnce({ ...meta, size: block + 12 }).mockResolvedValueOnce(new ArrayBuffer(block))
      .mockResolvedValueOnce(new Uint8Array([2, 3]).buffer).mockResolvedValueOnce({ ...meta, size: block + 25 });
    const source = await reopenHandle(structuredClone(ref), 'saved');
    expect(source.id).toBe('saved');
    expect(source.directoryGame).toBe(game);
    expect((await source.read(10, block + 2)).slice(-2)).toEqual(new Uint8Array([2, 3]));
    expect(invoke).toHaveBeenNthCalledWith(3, 'log_folder_read', { game, id, name, offset: block + 10, length: 2 });
    expect(await source.refresh?.()).toBe(true);
    expect(source.size).toBe(block + 25);
  });

  it('distinguishes a removed log from temporary access failures', async () => {
    invoke.mockRejectedValueOnce('not_found').mockRejectedValueOnce('permission_denied');
    expect(await fileGone(ref)).toBe(true);
    expect(await fileGone(ref)).toBe(false);
  });
});

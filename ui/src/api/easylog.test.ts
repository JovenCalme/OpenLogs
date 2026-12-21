import { afterEach, describe, expect, it, vi } from 'vitest';
import { EASYLOG_URL, installEasylog } from './easylog';

const { Blob: NodeBlob } = await vi.importActual<{ Blob: typeof Blob }>('node:buffer');
const { readFileSync } = await vi.importActual<{ readFileSync(path: string): Uint8Array }>('node:fs');
const { DecompressionStream: NodeDecompressionStream } = await vi.importActual<{
  DecompressionStream: typeof DecompressionStream;
}>('node:stream/web');

function archive() {
  return Uint8Array.from(readFileSync('public/addons/Easylog-1.1.4.zip')).buffer;
}

function mockInstall(failOn?: string) {
  const writeAttempts: string[] = [];
  const files = new Map<string, Blob>([
    ['OpenLogsLogger.lua', new NodeBlob(['old logger'])],
    ['OtherFile.txt', new NodeBlob(['leave this file'])],
  ]);
  const folder = {
    async getFileHandle(name: string, options?: { create: boolean }) {
      if (!files.has(name)) {
        if (!options?.create) throw new DOMException('Missing file', 'NotFoundError');
        files.set(name, new Blob());
      }
      return {
        getFile: () => files.get(name),
        async createWritable() {
          let next: Blob;
          return {
            async write(blob: Blob) {
              writeAttempts.push(name);
              if (name === failOn) throw new Error('Disk full');
              next = blob;
            },
            async close() { files.set(name, next); },
            async abort() {},
          };
        },
      };
    },
    async removeEntry(name: string) { files.delete(name); },
  };
  const getDirectoryHandle = vi.fn().mockResolvedValue(folder);
  const picker = vi.fn().mockResolvedValue({ name: 'AddOns', getDirectoryHandle });
  const fetch = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: archive });
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('DecompressionStream', NodeDecompressionStream);
  vi.stubGlobal('showDirectoryPicker', picker);
  vi.stubGlobal('fetch', fetch);
  return { files, getDirectoryHandle, picker, fetch, writeAttempts };
}

afterEach(() => vi.unstubAllGlobals());

describe('Easylog installer', () => {
  it('extracts the bundled release and leaves unrelated addon files in place', async () => {
    const { files, getDirectoryHandle, picker, fetch } = mockInstall();

    await expect(installEasylog()).resolves.toEqual({ kind: 'updated', written: 5, unchanged: 0 });

    expect(picker).toHaveBeenCalledWith({ id: 'openlogs-easylog-addons', mode: 'readwrite' });
    expect(fetch).toHaveBeenCalledWith(EASYLOG_URL);
    expect(getDirectoryHandle).toHaveBeenCalledWith('OpenLogsLogger', { create: true });
    expect(await files.get('OpenLogsLogger.toc')?.text()).toContain('## Version: 1.1.4');
    expect(await files.get('Locale.lua')?.text()).toContain('GetLocale');
    expect(files.get('RecordingShapes.tga')?.size).toBeGreaterThan(100_000);
    expect(await files.get('OpenLogsLogger.lua')?.text()).toContain('LoggingCombat');
    expect(await files.get('OtherFile.txt')?.text()).toBe('leave this file');
  });

  it('skips every unchanged file and writes only a file with different bytes', async () => {
    const { files, writeAttempts } = mockInstall();
    await installEasylog();
    writeAttempts.length = 0;

    await expect(installEasylog()).resolves.toEqual({ kind: 'updated', written: 0, unchanged: 5 });
    expect(writeAttempts).toEqual([]);

    const original = new Uint8Array(await files.get('RecordingShapes.tga')!.arrayBuffer());
    const modified = original.slice();
    modified[0] ^= 1;
    files.set('RecordingShapes.tga', new Blob([modified]));
    await expect(installEasylog()).resolves.toEqual({ kind: 'updated', written: 1, unchanged: 4 });
    expect(writeAttempts).toEqual(['RecordingShapes.tga']);
    expect(new Uint8Array(await files.get('RecordingShapes.tga')!.arrayBuffer())).toEqual(original);
  });

  it('leaves a newer addon version untouched', async () => {
    const { files, writeAttempts } = mockInstall();
    files.set('OpenLogsLogger.toc', new Blob(['## Version: 1.1.12\r\n']));
    await expect(installEasylog()).resolves.toEqual({ kind: 'newer', version: '1.1.12' });
    expect(writeAttempts).toEqual([]);
    expect(await files.get('OpenLogsLogger.toc')?.text()).toBe('## Version: 1.1.12\r\n');
  });

  it('rejects a non-addon folder before fetching or writing files', async () => {
    const { getDirectoryHandle, picker, fetch } = mockInstall();
    picker.mockResolvedValue({ name: 'Logs', getDirectoryHandle });

    await expect(installEasylog()).rejects.toThrow('Interface/AddOns');
    expect(fetch).not.toHaveBeenCalled();
    expect(getDirectoryHandle).not.toHaveBeenCalled();
  });

  it('does nothing when the directory picker is cancelled', async () => {
    const { getDirectoryHandle, picker, fetch } = mockInstall();
    picker.mockRejectedValue(new DOMException('Cancelled', 'AbortError'));

    await expect(installEasylog()).resolves.toBe(null);
    expect(fetch).not.toHaveBeenCalled();
    expect(getDirectoryHandle).not.toHaveBeenCalled();
  });

  it('restores the original addon files if a write fails mid-install', async () => {
    const { files } = mockInstall('RecordingShapes.tga');

    await expect(installEasylog()).rejects.toThrow('Disk full');
    expect(await files.get('OpenLogsLogger.lua')?.text()).toBe('old logger');
    expect(files.has('Locale.lua')).toBe(false);
    expect(files.has('RecordingButton.lua')).toBe(false);
    expect(files.has('RecordingShapes.tga')).toBe(false);
    expect(files.has('OpenLogsLogger.toc')).toBe(false);
  });
});

import { invoke } from '@tauri-apps/api/core';
import { IN_DESKTOP_APP } from '../build';
import { t, type MessageKey } from '../i18n/i18n';
import { compareVersions } from '../updateCheck';

export const EASYLOG_ARCHIVE = 'Easylog-1.1.5.zip';
export const EASYLOG_URL = `${import.meta.env.BASE_URL}addons/${EASYLOG_ARCHIVE}`;

const addonFolder = 'OpenLogsLogger';
// Update the manifest last so an interrupted update never advertises the new version early.
const files = ['Locale.lua', 'RecordingButton.lua', 'OpenLogsLogger.lua', 'RecordingShapes.tga', 'Icon.tga', 'OpenLogsLogger.toc'] as const;
type FileName = typeof files[number];
const manifest = 'OpenLogsLogger.toc';
type InstallResult = { kind: 'updated'; written: number; unchanged: number } | { kind: 'newer'; version: string };
type PickerWindow = Window & {
  showDirectoryPicker?: (options: { id: string; mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
};

export function canInstallEasylog(): boolean {
  return canUseNativeEasylog()
    || (typeof (window as PickerWindow).showDirectoryPicker === 'function' && typeof DecompressionStream === 'function');
}

export function canUseNativeEasylog(): boolean {
  return IN_DESKTOP_APP && /Windows/i.test(navigator.userAgent);
}

const nativeErrors = {
  newer: 'start.easylogNativeNewer',
  dialog: 'start.easylogNativeDialog',
  busy: 'start.easylogNativeBusy',
  permission: 'start.easylogNativePermission',
  wrongFolder: 'start.easylogWrongFolder',
  archive: 'start.easylogArchiveInvalid',
  write: 'start.easylogNativeWrite',
  rollback: 'start.easylogRestoreFailed',
  unsupported: 'start.easylogNativeUnsupported',
} satisfies Record<string, MessageKey>;

async function runNative<Result>(command: 'easylog_install' | 'easylog_save', cancelled: Result): Promise<Result> {
  try {
    return await invoke<Result>(command);
  } catch (error) {
    const code = error instanceof Error ? error.message : error;
    if (code === 'cancelled') return cancelled;
    const key = typeof code === 'string' && Object.hasOwn(nativeErrors, code)
      ? nativeErrors[code as keyof typeof nativeErrors]
      : 'start.easylogNativeWrite';
    throw new Error(t(key));
  }
}

export function saveEasylog(): Promise<boolean> {
  return runNative('easylog_save', false);
}

/** Read the fixed set of files in our bundled ZIP, before changing the selected directory. */
async function unpackEasylog(archive: ArrayBuffer): Promise<Map<FileName, Blob>> {
  const entries = new Map<FileName, Blob>();
  const view = new DataView(archive);
  const decode = new TextDecoder('utf-8', { fatal: true });
  let offset = 0;
  while (offset + 4 <= archive.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    if (offset + 30 > archive.byteLength) throw new Error(t('start.easylogArchiveInvalid'));
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const size = view.getUint32(offset + 22, true);
    const nameStart = offset + 30;
    const nameEnd = nameStart + view.getUint16(offset + 26, true);
    const payload = nameEnd + view.getUint16(offset + 28, true);
    if ((flags & 9) !== 0 || payload + compressedSize > archive.byteLength || (method !== 0 && method !== 8)) {
      throw new Error(t('start.easylogArchiveInvalid'));
    }
    const path = decode.decode(archive.slice(nameStart, nameEnd));
    const file = files.find(name => path === `${addonFolder}/${name}`);
    if (!file || entries.has(file)) throw new Error(t('start.easylogArchiveInvalid'));
    const compressed = new Blob([archive.slice(payload, payload + compressedSize)]);
    const content = method === 8
      ? await new Response(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob()
      : compressed;
    if (content.size !== size) throw new Error(t('start.easylogArchiveInvalid'));
    entries.set(file, content);
    offset = payload + compressedSize;
  }
  if (entries.size !== files.length || offset + 4 > archive.byteLength || view.getUint32(offset, true) !== 0x02014b50) {
    throw new Error(t('start.easylogArchiveInvalid'));
  }
  return entries;
}

async function saveFile(folder: FileSystemDirectoryHandle, name: FileName, contents: Blob) {
  const file = await folder.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(contents);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

async function readFile(folder: FileSystemDirectoryHandle, name: FileName): Promise<Blob | undefined> {
  try {
    const file = await folder.getFileHandle(name);
    return new Blob([await (await file.getFile()).arrayBuffer()]);
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
    return undefined;
  }
}

async function sameContents(first: Blob, second: Blob): Promise<boolean> {
  if (first.size !== second.size) return false;
  const [a, b] = await Promise.all([first.arrayBuffer(), second.arrayBuffer()]);
  const right = new Uint8Array(b);
  return new Uint8Array(a).every((byte, i) => byte === right[i]);
}

function tocVersion(toc: string): string | undefined {
  return /^##[ \t]*Version:[ \t]*([^\r\n]+)/mi.exec(toc)?.[1].trim();
}

async function installFiles(addons: FileSystemDirectoryHandle, entries: Map<FileName, Blob>): Promise<InstallResult> {
  const bundledVersion = tocVersion(await entries.get(manifest)!.text());
  if (!bundledVersion || compareVersions(bundledVersion, '') <= 0) throw new Error(t('start.easylogArchiveInvalid'));
  const folder = await addons.getDirectoryHandle(addonFolder, { create: true });
  const oldToc = await readFile(folder, manifest);
  const installedVersion = oldToc && tocVersion(await oldToc.text());
  if (installedVersion && compareVersions(installedVersion, bundledVersion) > 0) {
    return { kind: 'newer', version: installedVersion };
  }

  const changes: { name: FileName; contents: Blob; original?: Blob }[] = [];
  for (const name of files) {
    const contents = entries.get(name)!;
    const original = name === manifest ? oldToc : await readFile(folder, name);
    if (!original || !await sameContents(contents, original)) {
      changes.push({ name, contents, original });
    }
  }

  const touched: typeof changes = [];
  try {
    for (const change of changes) {
      touched.push(change);
      await saveFile(folder, change.name, change.contents);
    }
  } catch (error) {
    const restored = await Promise.allSettled(touched.map(async ({ name, original }) => {
      if (original) await saveFile(folder, name, original);
      else {
        try {
          await folder.removeEntry(name);
        } catch (error) {
          if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error;
        }
      }
    }));
    if (restored.some(result => result.status === 'rejected')) throw new Error(t('start.easylogRestoreFailed'));
    throw error;
  }
  return { kind: 'updated', written: changes.length, unchanged: files.length - changes.length };
}

/** Call from the install button, while the browser still has a user gesture. */
export async function installEasylog(): Promise<InstallResult | null> {
  if (canUseNativeEasylog()) return runNative<InstallResult | null>('easylog_install', null);
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  let addons: FileSystemDirectoryHandle;
  try {
    addons = await picker.call(window, { id: 'openlogs-easylog-addons', mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  if (addons.name.toLowerCase() !== 'addons') throw new Error(t('start.easylogWrongFolder'));
  const response = await fetch(EASYLOG_URL);
  if (!response.ok) throw new Error(t('start.easylogArchiveInvalid'));
  const entries = await unpackEasylog(await response.arrayBuffer());
  return navigator.locks
    ? navigator.locks.request('openlogs-easylog-install', () => installFiles(addons, entries))
    : installFiles(addons, entries);
}

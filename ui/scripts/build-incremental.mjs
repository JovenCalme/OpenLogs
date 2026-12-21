import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [previousManifest, newPacksDir, newExe, outputDir] = process.argv.slice(2).map(path => resolve(path));
if (process.platform !== 'win32' || process.argv.length !== 6) {
  throw new Error('Usage on Windows: node ui/scripts/build-incremental.mjs <previousManifest> <newPacksDir> <newExe> <outputDir>');
}

async function manifest(path) {
  const data = JSON.parse(await readFile(path, 'utf8'));
  const files = Object.entries(data.files ?? {});
  if (data.schema !== 1 || typeof data.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.version)
      || !files.length || !Object.hasOwn(data.files, 'index.json')
      || new Set(files.map(([name]) => name.toLowerCase())).size !== files.length) {
    throw new Error(`Invalid pack manifest: ${path}`);
  }
  for (const [name, entry] of files) {
    if (!/^(?:index\.json|[a-zA-Z0-9][a-zA-Z0-9-]*\.pack)$/.test(name) || !entry
        || !Number.isSafeInteger(entry.size) || entry.size < 0 || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      throw new Error(`Invalid pack manifest entry: ${name}`);
    }
  }
  return data;
}

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const before = await manifest(previousManifest);
const after = await manifest(join(newPacksDir, 'manifest.json'));
if (before.version.localeCompare('1.1.23', 'en', { numeric: true }) < 0) {
  throw new Error('Versions before 1.1.23 require the full installer');
}
if (after.version.localeCompare(before.version, 'en', { numeric: true }) <= 0) {
  throw new Error('The target version must be newer than the installed base');
}
const changed = [];
for (const [name, entry] of Object.entries(after.files)) {
  const file = join(newPacksDir, name);
  if ((await stat(file)).size !== entry.size || await sha256(file) !== entry.sha256) {
    throw new Error(`Pack does not match the target manifest: ${name}`);
  }
  if (entry.sha256 !== before.files[name]?.sha256 || entry.size !== before.files[name]?.size) changed.push(name);
}
const temp = await mkdtemp(join(tmpdir(), 'openlogs-incremental-'));
try {
  await mkdir(join(temp, 'payload', 'packs'), { recursive: true });
  await copyFile(newExe, join(temp, 'payload', 'openlogs.exe'));
  await copyFile(join(newPacksDir, 'manifest.json'), join(temp, 'payload', 'packs', 'manifest.json'));
  await copyFile(new URL('./incremental-update.ps1', import.meta.url), join(temp, 'apply.ps1'));
  await copyFile(new URL('./incremental-update.nsi', import.meta.url), join(temp, 'update.nsi'));
  for (const name of changed) await copyFile(join(newPacksDir, name), join(temp, 'payload', 'packs', name));

  const powershell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const version = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
    '[Diagnostics.FileVersionInfo]::GetVersionInfo([IO.Path]::GetFullPath("payload/openlogs.exe")).ProductVersion'],
  { cwd: temp, encoding: 'utf8', windowsHide: true }).trim();
  if (version !== after.version) throw new Error(`The replacement EXE has version ${version}. Expected ${after.version}.`);

  const compiler = process.env.MAKENSIS || join(process.env.LOCALAPPDATA, 'tauri/NSIS/makensis.exe');
  execFileSync(compiler, ['/V2', `/DOLD_VERSION=${before.version}`, `/DNEW_VERSION=${after.version}`, 'update.nsi'],
    { cwd: temp, stdio: 'inherit', windowsHide: true });
  const file = `OpenLogs-${after.version}-from-${before.version}-zh-CN-x64-update.exe`;
  await mkdir(outputDir, { recursive: true });
  // The temporary build volume may differ from the output volume.
  await copyFile(join(temp, 'update.exe'), join(outputDir, file + '.tmp'));
  await rename(join(outputDir, file + '.tmp'), join(outputDir, file));
  console.log(JSON.stringify({ file: join(outputDir, file), changed, reused: Object.keys(after.files).length - changed.length }));
} finally {
  await rm(temp, { recursive: true, force: true });
}

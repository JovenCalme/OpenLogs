import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rmdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'openlogs patch test-'));
const ps = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const sha256 = data => createHash('sha256').update(data).digest('hex');
const output = join(root, 'out');
const before = '1.1.23';
const after = '1.1.24';

async function fixture(version, packs) {
  const dir = join(root, version);
  await mkdir(join(dir, 'packs'), { recursive: true });
  const files = {};
  for (const [filename, text] of Object.entries(packs)) {
    const bytes = Buffer.from(text);
    await writeFile(join(dir, 'packs', filename), bytes);
    files[filename] = { sha256: sha256(bytes), size: bytes.length };
  }
  await writeFile(join(dir, 'packs/manifest.json'), JSON.stringify({ schema: 1, version, files }));
  // Compile inert dummy binaries with real Windows version metadata.
  const source = `using System.Reflection; [assembly: AssemblyInformationalVersion("${version}")] public class Program { public static void Main() { System.Threading.Thread.Sleep(10000); } }`;
  await writeFile(join(dir, 'fixture.cs'), source);
  execFileSync(ps, ['-NoProfile', '-NonInteractive', '-Command',
    'Add-Type -Path fixture.cs -OutputAssembly openlogs.exe -OutputType ConsoleApplication'],
  { cwd: dir, windowsHide: true });
  return dir;
}

try {
  const old = await fixture(before, { 'index.json': '{}', 'common.pack': 'reused pack' });
  const next = await fixture(after, { 'index.json': '{"changed":true}', 'common.pack': 'reused pack', 'new.pack': 'new pack' });
  const log = execFileSync(process.execPath, [resolve('ui/scripts/build-incremental.mjs'),
    join(old, 'packs/manifest.json'), join(next, 'packs'), join(next, 'openlogs.exe'), output], { encoding: 'utf8' });
  const summary = JSON.parse(log.trim().split('\n').at(-1));
  assert.deepEqual(summary.changed, ['index.json', 'new.pack']);
  assert.equal(summary.reused, 1);

  const run = () => execFileSync(summary.file, ['/S', '/D=' + old], { windowsHide: true, windowsVerbatimArguments: true, timeout: 20_000 });
  const running = spawn(join(old, 'openlogs.exe'), { windowsHide: true });
  try {
    await new Promise((resolve, reject) => { running.once('spawn', resolve); running.once('error', reject); });
    assert.throws(run, error => error.status === 2, 'running client refuses a patch');
    assert.equal(await readFile(join(old, 'packs/index.json'), 'utf8'), '{}');
  } finally {
    running.kill();
    await new Promise(resolve => running.once('exit', resolve));
  }
  const offline = join(old, 'packs', 'common.pack');
  const original = await readFile(offline);
  await writeFile(offline, 'corrupt pack');
  assert.throws(run, error => error.status === 2);
  assert.equal(await readFile(join(old, 'packs/index.json'), 'utf8'), '{}');
  await writeFile(offline, original);
  const blocked = join(old, 'packs', 'new.pack');
  await mkdir(blocked);
  assert.throws(run, error => error.status === 2);
  assert.equal(await readFile(join(old, 'packs/index.json'), 'utf8'), '{}', 'a failed replacement rolls back earlier pack changes');
  await rmdir(blocked);
  const unrelated = spawn(join(next, 'openlogs.exe'), { windowsHide: true });
  try {
    await new Promise((resolve, reject) => { unrelated.once('spawn', resolve); unrelated.once('error', reject); });
    run();
  } finally {
    unrelated.kill();
    await new Promise(resolve => unrelated.once('exit', resolve));
  }
  for (const path of ['openlogs.exe', 'packs/manifest.json', 'packs/index.json', 'packs/common.pack', 'packs/new.pack']) {
    assert.deepEqual(await readFile(join(old, path)), await readFile(join(next, path)), path);
  }
  assert.throws(run, error => error.status === 2, 'applying a patch twice should fail the base version check');
  console.log('Validated running client and corrupt pack rejection, failed replacement rollback, successful replacement and version mismatch.');
} finally {
  await rm(root, { recursive: true, force: true });
}

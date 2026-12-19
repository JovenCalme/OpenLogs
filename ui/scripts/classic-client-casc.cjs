// Read-only bridge from pinned client CASC roots to the installed
// wow.export WDT, WMO, M2 and BLP readers. Assets are written by the callers.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const tools = path.join(process.env.USERPROFILE,
  '.codex/mcp-servers/hated-wow-mcp/node_modules/hated-wow-mcp/dist/wowexport/lib');
const { LOCALAPPDATA } = process.env;
const cache = path.join(LOCALAPPDATA, 'lycheedev/cache');
const gameRoot = 'D:/World of Warcraft';
const BufferWrapper = require(path.join(tools, 'buffer'));
const LocalSource = require(path.join(tools, 'casc/casc-source-local'));
const listfile = require(path.join(tools, 'casc/listfile'));
const keys = require(path.join(tools, 'casc/tact-keys'));
const core = require(path.join(tools, 'core'));

const hashedPath = (key) => path.join(key.slice(0, 2), key.slice(2, 4), key);
const publicKeys = new Map(fs.readFileSync(path.join(cache, 'tact/WoW.txt'), 'utf8').toLowerCase()
  .split(/\r?\n/).map((line) => line.trim().split(/\s+/, 2)));
const bundledKey = keys.getKey;
keys.getKey = (name) => publicKeys.get(name.toLowerCase()) ?? bundledKey(name);

async function openClient(game) {
  const products = new Map([['titan', 'titan'], ['pandaria', 'classic'], ['retail', 'retail'], ['forever', 'forever']]);
  const product = products.get(game);
  if (!product) throw new Error(`Unknown client ${game}`);
  const installed = game === 'retail' || game === 'forever';
  // cmd.exe is needed for the Windows npm shim. Arguments here are fixed product IDs.
  const build = JSON.parse(execFileSync('cmd.exe', ['/d', '/s', '/c',
    `lycheedev data build-info --product ${product}${installed ? '' : ' --cdn=cn'} --locale zhCN`], { encoding: 'utf8' })).data;
  if (!build?.build_key) throw new Error(`Unable to identify ${game} client CASC build`);
  if (!listfile.isLoaded()) await listfile.load(path.join(cache, 'listfile/community-listfile.csv'));
  const root = build.client_root ?? gameRoot;
  const casc = new LocalSource(root);
  // The installed clients share the Data/data archive indexes.
  if (!installed) casc.storageDir = path.join(root, 'Data', build.product);
  casc.builds = [{ BuildKey: build.build_key, CDNKey: build.cdn_key, Version: build.version, Product: build.product }];
  const localConfig = casc.formatConfigPath.bind(casc);
  casc.formatConfigPath = (key) => fs.existsSync(localConfig(key)) ? localConfig(key) : path.join(cache, 'cdn/config', hashedPath(key));
  const local = casc.getDataFile.bind(casc);
  const cdn = `https://${build.cdn_hosts[0]}/${build.cdn_path}/data`;
  let archives;
  const loadRemote = async (key) => {
    const data = path.join(cache, 'cdn/data', hashedPath(key));
    if (fs.existsSync(data)) return fs.readFileSync(data);
    const keyUrl = hashedPath(key).replaceAll('\\', '/');
    const loose = await fetch(`${cdn}/${keyUrl}`).catch(() => null);
    if (loose?.ok) return Buffer.from(await loose.arrayBuffer());
    archives ??= fs.readdirSync(path.join(gameRoot, 'Data/indices')).filter((name) => /^[a-f0-9]{32}\.index$/.test(name));
    const needle = Buffer.from(key, 'hex');
    for (const name of archives) {
      const index = fs.readFileSync(path.join(gameRoot, 'Data/indices', name));
      const entry = index.indexOf(needle);
      // CASC archive index records are 24 bytes inside 4 KiB blocks.
      if (entry < 0 || entry % 4096 % 24 !== 0 || entry + 24 > index.length - 28) continue;
      const size = index.readUInt32BE(entry + 16);
      const offset = index.readUInt32BE(entry + 20);
      if (!size) continue;
      const url = hashedPath(name.slice(0, -6)).replaceAll('\\', '/');
      const response = await fetch(`${cdn}/${url}`, { headers: { Range: `bytes=${offset}-${offset + size - 1}` } });
      if (response.status !== 206) {
        await response.body?.cancel();
        continue;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === size) return bytes;
    }
    throw new Error(`CASC asset unavailable for ${game} ${build.version} (${key})`);
  };
  if (!installed) casc.getDataFile = async (key) => {
    try {
      return await local(key);
    } catch {
      return new BufferWrapper(await loadRemote(key));
    }
  };
  await casc.load();
  // Prefer Chinese content, including neutral assets present only in another locale.
  const locale = require(path.join(tools, 'casc/locale-flags')).flags;
  casc.locale = locale.zhCN | locale.enUS;
  core.view.casc = casc;
  return { casc, build, listfile, tools };
}

module.exports = { openClient, openClassicClient: openClient };

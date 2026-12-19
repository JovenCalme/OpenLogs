export const sites = {
  global: 'www.warcraftlogs.com',
  classic: 'classic.warcraftlogs.com',
  forever: 'forever.warcraftlogs.com',
  fresh: 'fresh.warcraftlogs.com',
  vanilla: 'vanilla.warcraftlogs.com',
  sod: 'sod.warcraftlogs.com',
} as const;

export type WclSite = keyof typeof sites;
export interface WclRef {
  site: WclSite;
  code: string;
  fight?: number | 'last';
}

export interface WclFight {
  id: number;
  encounterID: number;
  name: string;
  kill: boolean | null;
  startTime: number;
  endTime: number;
}

export interface WclReport {
  code: string;
  title: string;
  startTime: number;
  revision?: number | null;
  zone?: { name: string } | null;
  fights: WclFight[];
  masterData?: {
    actors?: { id: number; name: string }[];
    abilities?: { gameID: number; name: string }[];
  };
}

export interface WclEvent {
  timestamp: number;
  type: string;
  sourceID?: number;
  targetID?: number;
  abilityGameID?: number;
  amount?: number;
}

type Page = { data: WclEvent[]; nextPageTimestamp: number | null };

type Bridge = {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
};

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = (window as Window & { __TAURI_INTERNALS__?: Bridge }).__TAURI_INTERNALS__;
  return bridge?.invoke<T>(command, args) ?? Promise.reject('desktop');
}

export const wcl = {
  configured: () => invoke<boolean>('wcl_configured'),
  connect: (site: WclSite, id: string, secret: string) => invoke<void>('wcl_configure', { site, id, secret }),
  disconnect: () => invoke<void>('wcl_disconnect'),
  async report({ site, code }: WclRef): Promise<WclReport> {
    const report = await invoke<WclReport>('wcl_report', { site, code });
    if (!report || report.code !== code || !Number.isFinite(report.startTime)) throw 'format';
    const fights = (report.fights ?? []).filter((fight) => Number.isSafeInteger(fight.id) && fight.id > 0
      && Number.isFinite(fight.startTime) && Number.isFinite(fight.endTime) && fight.endTime > fight.startTime);
    return { ...report, fights };
  },
  events: ({ site, code }: WclRef, report: WclReport, fight: WclFight, start = fight.startTime) =>
    invoke<Page>('wcl_events', { site, code, fight: fight.id, start, end: fight.endTime, revision: report.revision ?? null }),
};

const defaultSiteKey = 'openlogs.wclDefaultSite';

export function readWclDefaultSite(): WclSite {
  try {
    const site = localStorage.getItem(defaultSiteKey);
    if (site && Object.hasOwn(sites, site)) return site as WclSite;
  } catch {
    // Browsers can disable local storage.
  }
  return 'global';
}

export function saveWclDefaultSite(site: WclSite) {
  try {
    localStorage.setItem(defaultSiteKey, site);
  } catch {
    // Links can always identify their own site.
  }
}

const codePattern = /^[A-Za-z0-9]{16}$/;
const localePrefixes = ['br', 'cn', 'de', 'es', 'fr', 'it', 'ko', 'ru', 'tw'];
const byHost = new Map<string, WclSite>([['warcraftlogs.com', 'global']]);
for (const site of Object.keys(sites) as WclSite[]) {
  const host = sites[site];
  byHost.set(host, site);
  const suffix = site === 'global' ? 'warcraftlogs.com' : host;
  for (const prefix of localePrefixes) byHost.set(`${prefix}.${suffix}`, site);
}

export function parseWclRef(input: string, fallback: WclSite = 'global'): WclRef {
  const value = input.trim();
  if (codePattern.test(value)) return { site: fallback, code: value };
  let url: URL;
  try {
    url = new URL(value.includes('://') ? value : `https://${value}`);
  } catch {
    throw 'code';
  }
  const site = byHost.get(url.hostname);
  const code = /^\/reports\/([A-Za-z0-9]{16})\/?$/.exec(url.pathname)?.[1];
  if (!site || url.protocol !== 'https:' || url.username || url.password || url.port || !code) throw 'code';
  const valueAt = url.searchParams.get('fight') ?? new URLSearchParams(url.hash.slice(1)).get('fight');
  if (valueAt === 'last') return { site, code, fight: 'last' };
  if (!valueAt) return { site, code };
  const fight = Number(valueAt);
  if (!/^\d+$/.test(valueAt) || !Number.isSafeInteger(fight) || fight <= 0 || fight > 0xffffffff) throw 'code';
  return { site, code, fight };
}

export const wclId = (ref: WclRef) => `wcl:${ref.site}:${ref.code}`;

export interface WclRecent {
  ref: WclRef;
  title: string;
  zone: string | null;
  fights: number;
  startedAt: number;
  addedAt: number;
}

const recentKey = 'openlogs.wclRecent.v1';

export function readWclRecent(): WclRecent[] {
  try {
    const rows = JSON.parse(localStorage.getItem(recentKey) ?? '[]') as unknown;
    if (!Array.isArray(rows)) return [];
    const entries = new Map<string, WclRecent>();
    for (const row of rows) {
      const site = row?.ref?.site === 'china' ? 'global' : row?.ref?.site;
      if (typeof row?.title !== 'string' || !Object.hasOwn(sites, site)
        || typeof row.ref?.code !== 'string' || !codePattern.test(row.ref.code)
        || !Number.isFinite(row.addedAt) || !Number.isFinite(row.startedAt) || !Number.isInteger(row.fights)) continue;
      const entry: WclRecent = { ...row, ref: { ...row.ref, site } };
      const id = wclId(entry.ref);
      const prior = entries.get(id);
      // Older builds could list the same Retail report under both 'china' and 'global'.
      entries.set(id, prior ? {
        ...prior,
        ref: { ...prior.ref, fight: prior.ref.fight ?? entry.ref.fight },
        addedAt: Math.min(prior.addedAt, entry.addedAt),
      } : entry);
    }
    return [...entries.values()];
  } catch {
    return [];
  }
}

export function saveWclRecent(entries: WclRecent[]) {
  try {
    localStorage.setItem(recentKey, JSON.stringify(entries));
  } catch {
    // Recent entries are still usable in the current window.
  }
}

export function rememberWcl(entries: WclRecent[], ref: WclRef, report: WclReport, now = Date.now()): WclRecent[] {
  const id = wclId(ref);
  const prior = entries.find((entry) => wclId(entry.ref) === id);
  const entry = {
    ref, title: report.title || ref.code, zone: report.zone?.name ?? null,
    fights: report.fights.filter((fight) => fight.encounterID > 0).length,
    startedAt: report.startTime, addedAt: prior?.addedAt ?? now,
  };
  if (prior) return entries.map((row) => row === prior ? entry : row);
  return [entry, ...entries].slice(0, 30);
}

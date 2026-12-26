export type ClassicRaidGame = 'titan' | 'pandaria';
export type ClassicCastRange = [self: 0 | 1, flags: number, hostileMin: number, hostileMax: number | null,
  friendlyMin: number, friendlyMax: number | null];

export interface ClassicRaidSpell {
  name: string;
  description?: string;
  auraDescription?: string;
  journalDescription?: string;
  iconFileId?: number;
  rangeMin?: number;
  rangeMax?: number;
  friendlyRange?: [number, number];
  castRanges?: Record<number, ClassicCastRange>;
  durationMs?: number;
}

interface ClassicRaidEncounter {
  name: string;
  mapId: number;
  spellIds: number[];
  npcs: { npcId?: number; name: string; displayId?: number; modelFileId?: number }[];
}

interface ClassicRaidData {
  build: string;
  maps?: Record<number, { name: string; encounterIds: number[] }>;
  encounters: Record<number, ClassicRaidEncounter>;
  spells: Record<number, ClassicRaidSpell>;
}

export interface ClassicBossAsset {
  npcId?: number | null;
  name: string;
  directory: string;
  mesh?: string;
  texture?: string;
  size?: number;
  portrait?: string;
}

export interface ClassicVehicleAsset extends ClassicBossAsset {
  kind: 'body' | 'attachment';
  hostile: boolean;
  attachmentOffset?: [number, number, number];
}

export interface ClassicVehicleScene {
  encounterId: number;
  mapId: number;
  units: Record<number, ClassicVehicleAsset>;
  hiddenNpcIds: number[];
}

export interface ClassicMapAsset {
  mesh: string;
  texture: string;
  surface?: string;
  topDown?: string;
  directory: string;
  uiMapId?: number;
  instanceId: number;
  encounters?: number[];
  phaseRegion?: boolean;
  elevationOffset?: number;
  minGroundZ?: number;
  bounds?: readonly number[];
}

type BossCatalogue = { build: string; encounters: Record<number, ClassicBossAsset[]>; vehicleScene?: ClassicVehicleScene };
type MapCatalogue = { build: string; maps: ClassicMapAsset[] };
type SpellTooltipCatalogue = { build: string; game: ClassicRaidGame; locale: string; spells: Record<number, ClassicRaidSpell> };
type RaidTables = ClassicRaidData & { bossAssets?: BossCatalogue; mapAssets?: MapCatalogue };

const tables = new Map<ClassicRaidGame, RaidTables>();
const requests = new Map<ClassicRaidGame, Promise<void>>();

export function isClassicRaidGame(game: unknown): game is ClassicRaidGame {
  return game === 'titan' || game === 'pandaria';
}

export function classicRaidData(game: unknown) {
  return isClassicRaidGame(game) ? tables.get(game) : undefined;
}

const json = async <T>(file: string): Promise<T | undefined> => {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${file}`);
    if (response.ok && response.headers.get('content-type')?.includes('json')) return await response.json() as T;
  } catch { /* Individual data files are optional. */ }
};

/** This catalogue is independent of retail, even for the same encounter or spell ID. */
export function loadClassicRaidData(game: ClassicRaidGame): Promise<void> {
  if (tables.has(game)) return Promise.resolve();
  const previous = requests.get(game);
  if (previous) return previous;
  const location = `replay3d-classic-clients/${game}`;
  const request = Promise.all([
    json<ClassicRaidData>(`game-data/classic-clients/${game}.json`),
    json<BossCatalogue>(`${location}/bosses/catalogue.json`),
    json<MapCatalogue>(`${location}/maps/catalogue.json`),
    json<SpellTooltipCatalogue>(`game-data/classic-clients/${game}-spell-tooltips.json`),
  ]).then(([data, bossAssets, mapAssets, tooltips]) => {
    if (data?.build && data.encounters && data.spells) {
      const spells = { ...data.spells };
      if (tooltips?.game === game && tooltips.build === data.build && tooltips.locale === 'zhCN') {
        for (const [id, spell] of Object.entries(tooltips.spells)) spells[Number(id)] = { ...spells[Number(id)], ...spell };
      }
      tables.set(game, {
        ...data,
        spells,
        bossAssets: bossAssets?.build === data.build ? bossAssets : undefined,
        mapAssets: mapAssets?.build === data.build ? mapAssets : undefined,
      });
    }
  })
    .finally(() => { requests.delete(game); });
  requests.set(game, request);
  return request;
}

export function classicBossAsset(game: unknown, encounter: number, npcId: number | undefined, name: string) {
  const bosses = classicRaidData(game)?.bossAssets?.encounters[encounter];
  return bosses?.find((boss) => npcId !== undefined && boss.npcId === npcId)
    ?? bosses?.find((boss) => !boss.npcId && boss.name.toLowerCase() === name.toLowerCase());
}

export function classicVehicleScene(game: unknown, encounterId: number, mapId: number | undefined) {
  const scene = classicRaidData(game)?.bossAssets?.vehicleScene;
  return scene?.encounterId === encounterId && scene.mapId === mapId ? scene : undefined;
}

export function classicSpellText(game: unknown, id: number, aura = false): string | undefined {
  const spells = classicRaidData(game)?.spells;
  if (!spells) return;
  const read = (spellId: number, field: 'description' | 'auraDescription', seen: Set<string>): string => {
    const spell = spells[spellId];
    const key = `${spellId}:${field}`;
    if (!spell || seen.has(key) || seen.size >= 12) return '';
    const chain = new Set([...seen, key]);
    const format = (text: string) => text
      .replace(/\|c[0-9a-f]{8}|\|r/gi, '')
      .replace(/\$@(spelldesc|spellaura|auradesc|spellname|spellicon)(\d+)/gi, (_, marker: string, ref: string) => {
        const type = marker.toLowerCase();
        if (type === 'spellicon') return '';
        if (type === 'spellname') return spells[Number(ref)]?.name ?? '…';
        return read(Number(ref), type === 'spelldesc' ? 'description' : 'auraDescription', chain) || '…';
      })
      .replace(/\$(\d*)d(?![a-zA-Z0-9])/gi, (token: string, ref: string, offset: number, source: string) => {
        const milliseconds = spells[Number(ref || spellId)]?.durationMs;
        if (milliseconds === -1) return '至取消';
        if (milliseconds === undefined || milliseconds <= 0) return '…';
        return `${milliseconds / 1000}${source[offset + token.length] === '秒' ? '' : ' 秒'}`;
      })
      .replace(/\$\{[^}]*\}|\$<[^>]*>|\$\d*[a-zA-Z]+\d*/g, '…')
      .trim();
    const desc = format(spell[field] ?? '');
    if (field === 'auraDescription') return /\p{Letter}/u.test(desc) ? desc : '';
    return /\p{Letter}/u.test(desc) ? desc : format(spell.journalDescription ?? '');
  };
  return read(id, aura ? 'auraDescription' : 'description', new Set()) || undefined;
}

const ASSETS = `${import.meta.env.BASE_URL}forever-assets/`;

export type ForeverDungeonArtKey = 'blackrock-upper' | 'blackrock-lower' | 'blackrock' | 'scholomance' | 'stratholme';

export type ForeverDungeonMap = { url: string; en: string; zh: string; width: number; height: number };

// The original zhCN world-map tiles from Forever 1.60.1.71346, assembled at native scale.
const map = (file: string, en: string, zh: string): ForeverDungeonMap => ({
  url: `${ASSETS}maps/${file}.webp`, en, zh, width: 1002, height: 668,
});

const upper = map('blackrock-spire-7', 'Upper Blackrock Spire', '黑石塔上层');
const lower = [
  map('blackrock-spire-3', 'Hordemar City', '霍德玛尔城'),
  map('blackrock-spire-2', 'Skitterweb Tunnels', '蛛网隧道'),
  map('blackrock-spire-1', "Tazz'Alor", '塔萨洛尔'),
  map('blackrock-spire-4', 'Hall of Blackhand', '黑手大厅'),
  map('blackrock-spire-5', "Halycon's Lair", '哈雷肯之巢'),
  map('blackrock-spire-6', 'Chamber of Battle', '战斗之厅'),
];

const MAPS: Record<ForeverDungeonArtKey, readonly ForeverDungeonMap[]> = {
  'blackrock-upper': [upper],
  'blackrock-lower': lower,
  blackrock: [upper, ...lower],
  scholomance: [
    map('scholomance-1', 'The Reliquary', '遗骨之穴'),
    map('scholomance-2', 'Chamber of Summoning', '召唤大厅'),
    map('scholomance-3', 'The Upper Study', '院长的书房（上层）'),
    map('scholomance-4', "Headmaster's Study", '院长的书房（下层）'),
  ],
  stratholme: [
    map('stratholme-1', "Crusaders' Square", '十字军广场'),
    map('stratholme-2', 'The Gauntlet', '街巷'),
  ],
};

export function foreverDungeonMaps(key: ForeverDungeonArtKey): readonly ForeverDungeonMap[] {
  return MAPS[key];
}

// Keys use DungeonEncounter IDs, not NPC IDs. Forty images are the matching CASC journal
// textures. The others are game model renders indexed by NPC on Forever Guide, including
// the original Baron Rivendare (NPC 10440, not Lord Aurius) and Lord Valthalak (NPC 16042).
const PORTRAITS: Readonly<Record<number, readonly number[]>> = {
  229: [267, 268, 269, 270, 271, 272, 273, 274, 275, 3062, 3063, 3068, 3069, 3070],
  289: [2801, 2802, 2803, 2804, 2805, 2806, 2807, 2808, 2809, 2810, 2811, 2812, 2813, 3055],
  329: [472, 473, 474, 475, 476, 477, 478, 479, 480, 481, 482, 483, 484, 2795, 2798, 2799, 2800],
};

const portraitMaps = new Map(Object.entries(PORTRAITS).flatMap(([mapId, ids]) => ids.map((id) => [id, Number(mapId)] as const)));

export function foreverDungeonBossPortrait(mapId: number | undefined, encounterId: number): string | null {
  const ownerMap = portraitMaps.get(encounterId);
  if (ownerMap === undefined || (mapId !== undefined && mapId !== ownerMap)) return null;
  return `${ASSETS}portraits/dungeon-${ownerMap}-${encounterId}.webp`;
}

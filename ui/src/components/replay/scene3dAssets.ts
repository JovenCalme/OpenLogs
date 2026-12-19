import type { Game, ReplayData, ReplayUnit } from '../../api/types';
import catalogueData from './scene3dCatalogue.json';
import { classicBossAsset, classicRaidData, classicVehicleScene } from '../../classicRaidData';
import { raidPlacementsAt } from './mapArt';
import type { Rgba, Scene3DMesh, createScene3DRenderer } from './scene3dRenderer';
import { loadSceneNativeMotion } from './scene3dNativeMotion';
import { addSpellModelSources } from './scene3dSpellModels';
import { terrainSampler } from './scene3dTerrain';
import { WEAPON_ROOT, representativeWeapons } from './scene3dWeapons';

const BASE = `${import.meta.env.BASE_URL}forever-assets/replay3d/`;
const PLAYER_BASE = `${import.meta.env.BASE_URL}replay3d-players/`;
const MESH_LIMIT = 180_000;
type Renderer = NonNullable<ReturnType<typeof createScene3DRenderer>>;
type Sources = { meshes?: Record<string, string>; textures?: Record<string, string>; surface?: string; surfaceMesh?: string };
type UnitAsset = { mesh: string; texture: string; size: number; root?: string; nameplateHeight?: number; additive?: boolean; opacity?: number; shapeshift?: boolean };
export type ReplayAssetGame = Game['kind'];
type MapAsset = { mesh: string; texture: string; surface?: string; topDown?: string; topDownBounds?: readonly number[]; directory?: string; uiMapId?: number; instanceId?: number; encounters?: number[]; phaseRegion?: boolean; elevationOffset?: number; minGroundZ?: number; bounds?: readonly number[] };
type Catalogue = { forms?: Record<number, UnitAsset & { directory: string }>; maps: MapAsset[]; bosses: Readonly<Record<string, Omit<UnitAsset, 'root'> & { directory?: string; encounters?: number[] }>> };
type Environment = MapAsset & { elevationOffset: number; color: Rgba; root: string };
const catalogue: Partial<Record<ReplayAssetGame, Catalogue>> = catalogueData;
const rootFor = (directory?: string) => directory ? `${import.meta.env.BASE_URL}${directory}/` : BASE;

export type SceneAssets = { meshes: Set<string>; textures: Set<string>; motions?: Set<string>; groundAt?: ReturnType<typeof terrainSampler> };

const PLAYER_MODELS: Readonly<Partial<Record<number, string>>> = {
  1: 'dwarf-fighter', // Warrior
  2: 'defender',    // Paladin
  3: 'scout',       // Hunter
  4: 'blood-elf-rogue', // Rogue
  5: 'healer',      // Priest
  6: 'undead',      // Death Knight
  7: 'orc-shaman',  // Shaman
  8: 'human-caster', // Mage
  9: 'caster',      // Warlock
  10: 'monk',       // Monk
  11: 'tauren',     // Druid
  12: 'night-elf-demon-hunter', // Demon Hunter
  13: 'dracthyr',   // Evoker
};

// A normal combat log identifies the class but has no character race or sex fields.
// A completed race-exclusive cast is evidence for choosing a race representative.
const RACIAL_MODELS = {
  human: { spells: [59752], fallback: 'defender', classes: { 3: 'scout', 4: 'scout', 5: 'human-caster', 8: 'human-caster', 9: 'human-caster' } },
  orc: { spells: [20572, 33697, 33702], fallback: 'fighter', classes: { 7: 'orc-shaman', 8: 'orc-shaman', 9: 'orc-shaman' } },
  dwarf: { spells: [20594], fallback: 'dwarf-fighter', classes: { 3: 'dwarf', 4: 'dwarf' }, size: 1.78 },
  nightElf: { spells: [58984], fallback: 'night-elf-healer', classes: { 12: 'night-elf-demon-hunter' } },
  undead: { spells: [7744, 20577], fallback: 'undead', classes: { 5: 'undead-caster', 8: 'undead-caster', 9: 'undead-caster' } },
  tauren: { spells: [20549], fallback: 'tauren', size: 2.5 },
  troll: { spells: [26297], fallback: 'troll', classes: { 5: 'troll-caster', 7: 'troll-caster', 8: 'troll-caster', 9: 'troll-caster', 11: 'troll-caster' } },
  bloodElf: { spells: [25046, 28730, 50613, 69179, 80483, 129597, 202719, 232633], fallback: 'blood-elf', classes: { 2: 'blood-elf-fighter', 4: 'blood-elf-rogue' } },
  draenei: { spells: [28880, 59542, 59543, 59544, 59545, 59547, 59548, 121093], fallback: 'draenei-caster', size: 2.2 },
  goblin: { spells: [69041, 69070], fallback: 'goblin-fighter', size: 1.55 },
  pandaren: { spells: [107079], fallback: 'monk' },
  dracthyr: { spells: [357214, 368970], fallback: 'dracthyr', size: 2.35 },
  gnome: { spells: [20589], fallback: 'gnome', size: 1.45 },
  worgen: { spells: [68992], fallback: 'worgen', size: 2.25 },
  vulpera: { spells: [312411, 312370, 312372], fallback: 'vulpera', size: 1.55 },
} satisfies Record<string, { spells: number[]; fallback: string; classes?: Partial<Record<number, string>>; size?: number }>;

type Race = keyof typeof RACIAL_MODELS;
const RETAIL_RACIALS = new Map(Object.entries(RACIAL_MODELS).flatMap(([race, profile]) => profile.spells.map((spell) => [spell, race as Race] as const)));
const FOREVER_RACIALS = new Map<number, Race>([
  [20600, 'human'], [20572, 'orc'], [20594, 'dwarf'], [20580, 'nightElf'], [7744, 'undead'], [20577, 'undead'],
  [20549, 'tauren'], [20554, 'troll'], [26296, 'troll'], [26297, 'troll'], [20589, 'gnome'],
]);

function playerRaces(data: ReplayData, game: ReplayAssetGame) {
  const spells = game === 'retail' ? RETAIL_RACIALS : game === 'forever' ? FOREVER_RACIALS : undefined;
  const result = new Map<number, Race | null>();
  if (!spells) return result;
  for (const cast of data.casts) {
    const race = spells.get(cast.spellId);
    if (!race || cast.outcome !== 'completed') continue;
    const previous = result.get(cast.caster);
    // Conflicting signals can occur in unusual fights with borrowed abilities.
    result.set(cast.caster, previous === undefined || previous === race ? race : null);
  }
  return result;
}

// Forever reports tamed hunters' pets as template 165189, without the
// original display ID. Prefer a family-specific skill over a custom name.
const petSkillModels = new Map<number, number>([
  ...[24450, 24452, 24453].map(id => [id, 2042] as const), // Prowl
  ...[24597, 24603, 24604, 24605].map(id => [id, 299] as const), // Furious Howl
  ...[24844, 25008, 25009, 25010, 25011, 25012].map(id => [id, 3249] as const),
  ...[7371, 26177, 26178, 26179, 26201, 26202].map(id => [id, 113] as const),
  ...[24640, 24583, 24586, 24587, 24588].map(id => [id, 5422] as const),
  [26064, 2408],
]);

const namedPets = new Map<string, number>([
  ['断牙', 2850], ['broken tooth', 2850], ['虎王邦加拉什', 731], ['king bangalash', 731],
  ['扫荡者', 5807], ['the rake', 5807], ['狮王休玛', 5828], ['humar the pridelord', 5828],
  ['豹', 2042], ['黑豹', 2042], ['cat', 2042], ['狼', 299], ['wolf', 299],
  ['野猪', 113], ['boar', 113], ['熊', 7444], ['bear', 7444], ['风蛇', 3249], ['wind serpent', 3249],
  ['蝎子', 5422], ['scorpid', 5422], ['猛禽', 1015], ['raptor', 1015], ['食腐鸟', 2830], ['carrion bird', 2830],
  ['乌龟', 2408], ['turtle', 2408], ['蝙蝠', 1512], ['bat', 1512], ['蜘蛛', 1998], ['spider', 1998],
  ['猫头鹰', 1996], ['owl', 1996], ['螃蟹', 830], ['crab', 830], ['鳄鱼', 1150], ['crocolisk', 1150],
  ['陆行鸟', 3245], ['tallstrider', 3245], ['狮子', 3243], ['lion', 3243],
]);

function hunterPetModels(data: ReplayData) {
  const pets = new Map(data.units.filter(u => u.kind === 'pet' && u.npcId === 165189)
    .map(u => [u.actor, namedPets.get(u.name.toLowerCase())]));
  if (!pets.size) return pets;
  for (const cast of data.casts) {
    const actor = cast.caster;
    if (!pets.has(actor) || cast.outcome !== 'completed') continue;
    const model = petSkillModels.get(cast.spellId);
    if (model) {
      const named = pets.get(actor);
      // Preserve the named cat's skin when its Prowl confirms the family.
      if (!(model === 2042 && named && [2850, 731, 5807, 5828, 3243].includes(named))) pets.set(actor, model);
    }
    // Claw is shared by several families. A cat represents an otherwise
    // unknown claw user, and stronger evidence always overrides it.
    if (!pets.get(actor) && [16827, 16828, 16829, 16830, 16831, 16832, 3009, 3010].includes(cast.spellId)) {
      pets.set(actor, 2042);
    }
  }
  return pets;
}

function unitAsset(unit: ReplayUnit, encounter: number, game: ReplayAssetGame, race?: Race | null): UnitAsset | undefined {
  const legacyOnyxia = encounter === 1084 && /^(奥妮克希亚|奧妮克希亞|Onyxia)$/i.test(unit.name) ? 10184 : undefined;
  const npcId = unit.npcId ?? legacyOnyxia;
  const classic = unit.kind === 'boss' || unit.kind === 'add' ? classicBossAsset(game, encounter, npcId, unit.name) : undefined;
  if (classic?.mesh && classic.texture && classic.size) {
    return { mesh: classic.mesh, texture: classic.texture, size: classic.size, root: rootFor(classic.directory) };
  }
  const boss = npcId === undefined ? undefined : catalogue[game]?.bosses[npcId];
  if (boss && (!boss.encounters || boss.encounters.includes(encounter))) {
    return { mesh: boss.mesh, texture: boss.texture, size: boss.size, root: rootFor(boss.directory), nameplateHeight: boss.nameplateHeight, additive: boss.additive };
  }
  if (unit.kind === 'player') {
    const classId = unit.classId ?? 0;
    const profile: { fallback: string; classes?: Readonly<Partial<Record<number, string>>>; size?: number } | undefined = race ? RACIAL_MODELS[race] : undefined;
    const model = profile?.classes?.[classId] ?? profile?.fallback ?? PLAYER_MODELS[classId];
    return model ? { mesh: model, texture: model, size: profile?.size ?? 2.05, root: PLAYER_BASE } : { mesh: 'human', texture: 'human', size: 1.8 };
  }
  if (unit.kind === 'pet' && game !== 'forever') return { mesh: 'wolf', texture: 'wolf', size: 1 };
  // An unidentified Forever summon keeps its position marker and nameplate.
  if (unit.kind === 'add' && game !== 'forever') return { mesh: 'skeleton', texture: 'skeleton', size: 1.6 };
  return undefined;
}

export function inSceneBounds(bounds: readonly number[], east: number, north: number): boolean {
  const [minEast, minNorth, maxEast, maxNorth] = bounds;
  return east >= minEast && east <= maxEast && north >= minNorth && north <= maxNorth;
}

export function scenePhaseRegion(data: ReplayData, game: ReplayAssetGame, uiMapId: number | null): ((time: number) => string | undefined) | undefined {
  const regions = classicRaidData(game)?.mapAssets?.maps.filter((map) =>
    map.phaseRegion && map.instanceId === data.instanceId && map.uiMapId === uiMapId
      && map.bounds && map.encounters?.includes(data.encounterId));
  if (!regions?.length) return undefined;
  const positionsAt = raidPlacementsAt(data);
  return (time) => {
    const positions = positionsAt(time, uiMapId ?? undefined);
    return regions.find(({ bounds }) =>
      positions.filter(({ x, y }) => inSceneBounds(bounds!, -y, x)).length > positions.length / 2)?.mesh;
  };
}

export function sceneEnvironment(data: ReplayData, game: ReplayAssetGame, uiMapId?: number | null, region?: string, projection: '3d' | '2d' = '3d'): Environment | undefined {
  const topDownOnly = projection === '2d';
  let samples: [east: number, north: number][] | undefined;
  let best: { map: MapAsset; score: number; area: number } | undefined;
  const maps: readonly MapAsset[] = classicRaidData(game)?.mapAssets?.maps ?? catalogue[game]?.maps ?? [];
  for (const map of maps) {
    const bounds = topDownOnly ? map.topDownBounds ?? map.bounds : map.bounds;
    if (topDownOnly && (!map.topDown || !bounds)) continue;
    if (region === undefined ? map.phaseRegion : map.mesh !== region) continue;
    if (data.instanceId && map.instanceId && data.instanceId !== map.instanceId) continue;
    if (map.encounters && !map.encounters.includes(data.encounterId)) continue;
    if (map.uiMapId && (uiMapId != null ? uiMapId !== map.uiMapId : !data.tracks.some((track) => track.map.includes(map.uiMapId!)))) continue;
    if (!map.encounters && !map.uiMapId && (!map.instanceId || data.instanceId !== map.instanceId)) continue;
    let coverage = 0;
    let area = Infinity;
    if (bounds) {
      samples ??= sceneSamples(data, uiMapId, game);
      const [minEast, minNorth, maxEast, maxNorth] = bounds;
      const covered = samples.filter(([east, north]) => inSceneBounds(bounds, east, north));
      if (covered.length === 0 && !region) continue;
      coverage = samples.length ? covered.length / samples.length : 0;
      if (topDownOnly && coverage <= 0.5) continue;
      area = (maxEast - minEast) * (maxNorth - minNorth);
    }
    // Hyjal's outdoor terrain overlaps the rooms beneath it. A few players
    // at the entrance should not move the raid back to the mountain surface.
    const interior = game === 'forever' && map.instanceId === 2981 && map.encounters?.length === 1 && coverage > 0.5;
    const score = (interior ? 5 : map.encounters ? 4 : 0) + (map.uiMapId ? 2 : 0) + (map.instanceId ? 1 : 0) + coverage;
    if (best === undefined || score > best.score || (score === best.score && area < best.area)) best = { map, score, area };
  }
  if (best) return { ...best.map, root: rootFor(best.map.directory), elevationOffset: best.map.elevationOffset ?? 0, color: [0.54, 0.5, 0.44, 1] };
}

type Backdrop = {
  instanceId: number;
  encounters: number[];
  bounds: number[];
  tiles?: number[];
  topDown: string;
  coverage: string;
};

// A dungeon run or trash fight may have no encounter ID. Require a matching
// instance in that case. The 64 x 64 ADT grid starts in the north-west.
function dungeonBackdrop(data: ReplayData, floor: number | null, room?: readonly number[]) {
  const maps: readonly Backdrop[] = catalogueData.forever.backdrops;
  const candidates = maps.filter(map => data.instanceId
    ? map.instanceId === data.instanceId
    : data.encounterId > 0 && map.encounters.includes(data.encounterId));
  if (!candidates.length) return;
  // Some old boss cutaways stop at the doorway. Keep their detailed view
  // unless a larger overview actually covers more of the raid's movement.
  if (room) {
    const players = new Set(data.units.filter(u => u.kind === 'player').map(u => u.actor));
    const outside = data.tracks.some(track => players.has(track.actor) && track.x.some((north, i) => {
      if (floor != null && track.map[i] !== floor) return false;
      const east = -track.y[i];
      return !inSceneBounds(room, east, north) && candidates.some(map => inSceneBounds(map.bounds, east, north));
    }));
    if (!outside) return;
  }
  const points = sceneSamples(data, floor, 'forever');
  for (const map of candidates) {
    const tiles = map.tiles && new Set(map.tiles);
    const covered = points.filter(([east, north]) => {
      if (!inSceneBounds(map.bounds, east, north)) return false;
      if (!tiles) return true;
      const column = Math.floor(32 + east * 3 / 1600);
      const row = Math.floor(32 - north * 3 / 1600);
      return tiles.has(column * 64 + row);
    });
    if (covered.length > points.length / 2) return map;
  }
}

// A calibrated backdrop must not clip units or spell effects outside the image.
export function foreverBackdrop(data: ReplayData, floor: number | null) {
  const scene = sceneEnvironment(data, 'forever', floor, undefined, '2d');
  const room = scene?.topDownBounds ?? scene?.bounds;
  const fallback = dungeonBackdrop(data, floor, room);
  const bounds = fallback?.bounds ?? room;
  const name = fallback?.topDown ?? scene?.topDown;
  if (!name || !bounds) return;
  const [west, south, east, north] = bounds;
  const root = fallback ? rootFor('replay3d-forever-extra') : scene?.root;
  if (!root) return;
  return {
    bounds: { minX: south, maxX: north, minY: -east, maxY: -west },
    imageUrl: root + name + '.webp',
    overview: fallback?.coverage === 'overview',
  };
}

function sceneSamples(data: ReplayData, uiMapId: number | null | undefined, game: ReplayAssetGame): [east: number, north: number][] {
  const vehicles = classicVehicleScene(game, data.encounterId, data.instanceId);
  const friendly = new Set(data.units.filter((unit) => {
    const vehicle = unit.npcId === undefined ? undefined : vehicles?.units[unit.npcId];
    return unit.kind === 'player' || (vehicle?.kind === 'body' && !vehicle.hostile);
  }).map((unit) => unit.actor));
  const points = (tracks: ReplayData['tracks']) => tracks.flatMap((track) => {
    const floorSamples = uiMapId == null ? null : track.map.flatMap((map, i) => map === uiMapId ? [i] : []);
    const length = floorSamples?.length ?? track.t.length;
    if (length === 0) return [];
    const indices = new Set([0, 0.25, 0.5, 0.75, 1].map((fraction) => Math.floor((length - 1) * fraction)));
    return [...indices].map((index): [number, number] => {
      const i = floorSamples?.[index] ?? index;
      return [-track.y[i], track.x[i]];
    });
  });
  const friendlyPoints = points(data.tracks.filter((track) => friendly.has(track.actor)));
  return friendlyPoints.length ? friendlyPoints : points(data.tracks);
}

// SpellShapeshiftForm (Forever 71427). Use the base display when the
// combat log gives no evidence of the player's race or chosen customization.
const druidDisplays = new Map<number, [base: number, tauren: number]>([
  [768, [892, 8571]], [5487, [2281, 2289]], [9634, [2281, 2289]],
  [783, [918, 918]], [1066, [2428, 2428]], [24858, [15374, 15375]],
]);

function druidForms(data: ReplayData, races: Map<number, Race | null>) {
  // A self-applied form identifies the model even when no class was recorded.
  const candidates = new Set(data.units.filter(u => u.kind === 'player' && (u.classId == null || u.classId === 11)).map(u => u.actor));
  const result = new Map<number, { startMs: number; endMs: number; asset: UnitAsset }[]>();
  if (!candidates.size) return result;
  for (const { target, source, buff, spellId, startMs, endMs } of data.auras) {
    if (!buff || source !== target || !candidates.has(target) || endMs <= startMs) continue;
    const displays = druidDisplays.get(spellId);
    if (!displays) continue;
    const display = displays[races.get(target) === 'tauren' ? 1 : 0];
    const form = catalogue.forever?.forms?.[display];
    if (!form) continue;
    const timeline = result.get(target) ?? [];
    timeline.push({ startMs, endMs, asset: { ...form, root: rootFor(form.directory), shapeshift: true } });
    result.set(target, timeline);
  }
  for (const timeline of result.values()) timeline.sort((a, b) => a.startMs - b.startMs);
  return result;
}

export function sceneAssetSpec(data: ReplayData, game: ReplayAssetGame, uiMapId?: number | null, region?: string): Sources & { unit(unit: ReplayUnit, time?: number): UnitAsset | undefined; environment?: Environment } {
  const meshes: Record<string, string> = {};
  const textures: Record<string, string> = {};
  const races = playerRaces(data, game);
  const forms = game === 'forever' ? druidForms(data, races) : undefined;
  const hunterPets = game === 'forever' ? hunterPetModels(data) : undefined;
  // Soul Tether gives each fragment its player's GUID as owner. The client
  // template lacks a baked body texture, so show a translucent owner model.
  const soulOwners = game === 'forever' && data.encounterId === 3346
    ? new Map(data.units.filter(unit => unit.kind === 'player').map(unit => [unit.actor, unit]))
    : undefined;
  const vehicles = classicVehicleScene(game, data.encounterId, data.instanceId);
  const unit = (actor: ReplayUnit, time?: number): UnitAsset | undefined => {
    const timeline = forms?.get(actor.actor);
    if (timeline && time !== undefined) {
      const active = timeline.findLast(form => form.startMs <= time);
      if (active && time < active.endMs) return active.asset;
    }
    if (actor.npcId === 256819 && actor.owner != null) {
      const owner = soulOwners?.get(actor.owner);
      const model = owner && unitAsset(owner, data.encounterId, game, races.get(owner.actor));
      if (model) return { ...model, additive: true, opacity: 0.35 };
    }
    const npcId = actor.npcId;
    if (npcId !== undefined && vehicles?.hiddenNpcIds.includes(npcId)) return undefined;
    const vehicle = npcId === undefined ? undefined : vehicles?.units[npcId];
    if (vehicle?.mesh && vehicle.texture && vehicle.size) {
      return { mesh: vehicle.mesh, texture: vehicle.texture, size: vehicle.size, root: rootFor(vehicle.directory) };
    }
    const representative = hunterPets?.get(actor.actor);
    if (representative) {
      const pet = catalogue.forever?.bosses[representative];
      if (pet) return { mesh: pet.mesh, texture: pet.texture, root: rootFor(pet.directory), size: Math.min(pet.size, 1.8) };
    }
    return unitAsset(actor, data.encounterId, game, races.get(actor.actor));
  };
  const placed = new Set(data.tracks.filter((track) => track.t.length > 0).map((track) => track.actor));
  for (const actor of data.units) {
    if (!placed.has(actor.actor)) continue;
    const asset = unit(actor);
    if (!asset) continue;
    for (const model of [asset, ...(forms?.get(actor.actor) ?? []).map(form => form.asset)]) {
      const root = model.root ?? BASE;
      meshes[model.mesh] = `${root}${model.mesh}.json`;
      textures[model.texture] = `${root}${model.texture}.webp`;
    }
    const weapons = representativeWeapons(actor);
    if (weapons) for (const weapon of [weapons.right, weapons.left]) {
      if (!weapon) continue;
      meshes[`weapon-${weapon}`] = `${WEAPON_ROOT}${weapon}.json`;
      textures[`weapon-${weapon}`] = `${WEAPON_ROOT}${weapon}.webp`;
    }
  }
  const environment = sceneEnvironment(data, game, uiMapId, region);
  addSpellModelSources(data, meshes, textures);
  if (environment) {
    meshes[environment.mesh] = `${environment.root}${environment.mesh}.json`;
    textures[environment.texture] = `${environment.root}${environment.texture}.webp`;
  }
  return {
    meshes, textures, unit, environment,
    surface: environment?.surface ? `${environment.root}${environment.surface}.json` : undefined,
    surfaceMesh: environment?.surface ? undefined : environment?.mesh,
  };
}

type PackedSceneMesh = Scene3DMesh & { floorIndices?: Scene3DMesh['indices'] };

async function fetchMesh(url: string, signal: AbortSignal): Promise<PackedSceneMesh | null> {
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  const { positions, indices, uvs, floorIndices } = await response.json();
  if (!Array.isArray(positions) || positions.length % 3 !== 0) return null;
  const vertices = positions.length / 3;
  if (!vertices || vertices > MESH_LIMIT || positions.some((value) => !Number.isFinite(value))) return null;
  const readIndices = (list: unknown): Scene3DMesh['indices'] | undefined => {
    if (!Array.isArray(list) || list.length % 3 !== 0 || list.length > MESH_LIMIT * 6 ||
        list.some((index) => !Number.isInteger(index) || index < 0 || index >= vertices)) return undefined;
    return vertices <= 65536 ? new Uint16Array(list) : new Uint32Array(list);
  };
  const triangles = readIndices(indices);
  if (!triangles) return null;
  return {
    positions: new Float32Array(positions),
    indices: triangles,
    floorIndices: readIndices(floorIndices),
    uvs: Array.isArray(uvs) && uvs.length === vertices * 2 ? new Float32Array(uvs) : undefined,
  };
}

export function loadSceneAssets(renderer: Renderer, assets: SceneAssets, sources: Sources, signal: AbortSignal, invalidate: () => void) {
  if (sources.surface) {
    void fetchMesh(sources.surface, signal).then((mesh) => {
      if (!mesh || signal.aborted) return;
      assets.groundAt = terrainSampler(mesh);
      invalidate();
    }).catch(() => {});
  }
  for (const [key, url] of Object.entries(sources.meshes ?? {})) {
    void fetchMesh(url, signal).then((mesh) => {
      if (!mesh || signal.aborted) return;
      if (!renderer.setMesh(key, mesh)) return;
      assets.meshes.add(key);
      if (sources.surfaceMesh === key && mesh.floorIndices) assets.groundAt = terrainSampler({ ...mesh, indices: mesh.floorIndices });
      invalidate();
      void loadSceneNativeMotion(renderer, key, mesh.positions.length / 3, signal, () => {
        assets.motions?.add(key);
        invalidate();
      });
    }).catch(() => {});
  }
  for (const [key, url] of Object.entries(sources.textures ?? {})) {
    const image = new Image();
    if (new URL(url, location.href).origin !== location.origin) image.crossOrigin = 'anonymous';
    const abort = () => { image.onload = image.onerror = null; image.removeAttribute('src'); };
    signal.addEventListener('abort', abort, { once: true });
    image.onload = () => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) return;
      try {
        if (renderer.setTexture(key, image)) {
          assets.textures.add(key);
          invalidate();
        }
      } catch { /* No texture is preferable to a browser-blocked source. */ }
    };
    image.onerror = () => signal.removeEventListener('abort', abort);
    image.src = url;
  }
}

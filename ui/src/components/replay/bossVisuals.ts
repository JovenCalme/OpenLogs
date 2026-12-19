import type { EffectInstance, ReplayCast, ReplayData } from '../../api/types';
import { type EffectSide, effectMissingDirection, effectPoseAt, playerEffectSource } from './effects';
import type { Rgba, Scene3DDecal } from './scene3dRenderer';

export type SpellVisualStage = 'cast' | 'launch' | 'travel' | 'impact' | 'aura' | 'area';
type ReplayVisualStage = SpellVisualStage | 'groundImpact';

type EffectRow = {
  index: number;
  type: number;
  targets: number[];
  difficultyId?: number;
  radiusYd?: number;
  triggerSpell?: number;
};

export type VisualSpell = {
  effects: EffectRow[];
  school?: number;
  hasMissile?: boolean;
  coneAngleDeg?: number;
};

export type VisualSpellTable = Readonly<Record<number, VisualSpell>>;

type Footprint = { radius: number; center: 'source' | 'target'; coneAngle?: number };

export type SpellVisual = {
  spellId: number;
  stage: ReplayVisualStage;
  source: number;
  sourceNpcId?: number;
  target: number | null;
  start: number;
  end: number;
  school: number;
  periodic?: boolean;
  helpful?: boolean;
  area?: EffectInstance;
  footprint?: Footprint;
  placementTarget?: number;
  /** A logged contact can provide the visual for this instant cast. */
  contact?: boolean;
};

type IndexedVisual = SpellVisual & { latestEnd: number };
type SpellVisualIndex = { actions: IndexedVisual[]; auras: IndexedVisual[] };
export type SpellVisualPoint = { x: number; y: number; z: number; facing?: number; height: number };

const CONTACT_MS = 520;
const LAUNCH_MS = 800;
const MAX_FLIGHT_MS = 3_000;
const LINKED_IMPACT_MS = 100;
const MAX_RADIUS_YD = 200;
const DAMAGE_EFFECT_TYPES = new Set([2, 58]);
const CONE_TARGETS = new Set([24, 54, 104]);
const spellTables = new Map<string, VisualSpellTable>();

export async function loadVisualJson<T>(path: string, signal: AbortSignal): Promise<T | undefined> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${path}`, { signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return;
    return await response.json() as T;
  } catch {
    // Older desktop bundles may omit the optional client visual files.
    return undefined;
  }
}

export async function loadVisualSpells(game: string, signal: AbortSignal, side: EffectSide = 'boss'): Promise<VisualSpellTable> {
  if (game !== 'retail' && game !== 'forever') return {};
  const key = `${side}:${game}`;
  const cached = spellTables.get(key);
  if (cached) return cached;
  const directory = side === 'boss' ? 'replay3d-boss-effects' : 'replay3d-player-vfx';
  const data = await loadVisualJson<{ game: string; spells: VisualSpellTable }>(`${directory}/${game}.json`, signal);
  if (data?.game !== game || !data.spells || signal.aborted) return {};
  spellTables.set(key, data.spells);
  return data.spells;
}

function footprintFor(spell: VisualSpell | undefined, difficulty: number | undefined): Footprint | undefined {
  if (!spell) return;
  const shapes: Footprint[] = [];
  for (const row of spell.effects) {
    if (!DAMAGE_EFFECT_TYPES.has(row.type) || !row.radiusYd || row.radiusYd > MAX_RADIUS_YD) continue;
    if (!difficulty && spell.effects.some(entry => entry.index === row.index && entry.difficultyId)) continue;
    if (row.difficultyId !== (difficulty || undefined)) {
      if (row.difficultyId || spell.effects.some(entry => entry.index === row.index && entry.difficultyId === difficulty)) continue;
    }
    const [a, b] = row.targets;
    if (a === 22 && b === 15 || a === 18 && b === 16) {
      shapes.push({ radius: row.radiusYd, center: 'source' });
    } else if (a === 53 && b === 16) {
      shapes.push({ radius: row.radiusYd, center: 'target' });
    } else if (CONE_TARGETS.has(a) && !b && spell.coneAngleDeg && spell.coneAngleDeg < 360) {
      shapes.push({ radius: row.radiusYd, center: 'source', coneAngle: spell.coneAngleDeg });
    }
  }
  const [shape] = shapes;
  if (shape && shapes.every(entry => entry.radius === shape.radius && entry.center === shape.center && entry.coneAngle === shape.coneAngle)) {
    return shape;
  }
}

const contactKey = (source: number, spell: number, target: number) => `${source}:${spell}:${target}`;
const pairKey = (source: number, spell: number) => `${source}:${spell}`;

function contacts(data: ReplayData, spells: VisualSpellTable, visibleLifetimes: ReadonlyMap<string, number>,
  accepts: (actor: number, spell: number, time: number) => boolean, player: boolean) {
  const excludes = new Set(data.effects.filter(effect => effect.anchor && (player || effect.category === 'boss_mechanic'))
    .flatMap(effect => [effect.spellId, ...effect.hitSpellIds ?? []]));
  const visuals: SpellVisual[] = [];
  const direct = new Map<string, SpellVisual[]>();
  for (const track of data.spellImpacts ?? []) {
    if (player && track.periodic && !visibleLifetimes.has(`${track.spellId}:impact`)) continue;
    const shape = track.helpful || track.periodic || excludes.has(track.spellId) ? undefined
      : footprintFor(spells[track.spellId], data.difficulty);
    const expiresIn = Math.max(CONTACT_MS, visibleLifetimes.get(`${track.spellId}:impact`) ?? 0);
    for (const [index, t] of track.t.entries()) {
      if (!accepts(track.source, track.spellId, t)) continue;
      const target = track.target[index];
      if (target == null) continue;
      const visual = { spellId: track.spellId, source: track.source, target, start: t, end: t + expiresIn,
        stage: 'impact' as const, school: track.school || spells[track.spellId]?.school || 0,
        periodic: track.periodic, helpful: track.helpful, footprint: shape };
      visuals.push(visual);
      if (track.periodic || !target || track.helpful && !player) continue;
      const key = contactKey(track.source, track.spellId, target);
      const matches = direct.get(key);
      if (matches) matches.push(visual);
      else direct.set(key, [visual]);
    }
  }
  for (const matches of direct.values()) matches.sort((a, b) => a.start - b.start);
  return { visuals, direct };
}

function nextContact(cast: ReplayCast, spell: VisualSpell | undefined, direct: ReadonlyMap<string, SpellVisual[]>, launched: number, nextLaunch: number) {
  if (cast.target == null || cast.target === cast.caster) return;
  const spells = new Set([cast.spellId, ...(spell?.effects.flatMap(row => row.triggerSpell ? [row.triggerSpell] : []) ?? [])]);
  let first: SpellVisual | undefined;
  for (const id of spells) {
    const matches = direct.get(contactKey(cast.caster, id, cast.target));
    if (!matches) continue;
    let lo = 0;
    let hi = matches.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (matches[mid].start < launched) lo = mid + 1;
      else hi = mid;
    }
    const visual = matches[lo];
    if (visual && visual.start < nextLaunch && visual.start - launched <= MAX_FLIGHT_MS &&
        (!first || visual.start < first.start)) first = visual;
  }
  return first;
}

function intervalIndex(visuals: SpellVisual[]): IndexedVisual[] {
  let latestEnd = 0;
  return visuals.sort((a, b) => a.start - b.start).map(visual => ({
    ...visual, latestEnd: latestEnd = Math.max(latestEnd, visual.end),
  }));
}

export function indexSpellVisuals(data: ReplayData, spells: VisualSpellTable = {},
  visibleLifetimes: ReadonlyMap<string, number> = new Map(), side: EffectSide = 'boss'): SpellVisualIndex {
  const player = side === 'player';
  const units = new Map(data.units.map(unit => [unit.actor, unit]));
  const friendly = (actor: number) => playerEffectSource(units.get(actor)?.kind);
  const enemy = (actor: number) => {
    const kind = units.get(actor)?.kind;
    return kind === 'boss' || kind === 'add';
  };
  const debuffImpacts = new Map<number, EffectInstance[]>();
  for (const area of data.effects) {
    if (area.category !== 'boss_mechanic' || area.anchor?.type !== 'unit' || area.anchor.actor !== area.target) continue;
    for (const spell of area.hitSpellIds ?? []) {
      const areas = debuffImpacts.get(spell);
      if (areas) areas.push(area);
      else debuffImpacts.set(spell, [area]);
    }
  }
  const playerContact = (actor: number, spell: number, time: number) =>
    friendly(actor) && !debuffImpacts.get(spell)?.some(area =>
      area.target === actor && time >= area.startMs && time <= area.endMs + LINKED_IMPACT_MS);
  const { visuals, direct } = contacts(data, spells, visibleLifetimes,
    (actor, spell, time) => playerContact(actor, spell, time) === player, player);
  if (!player) for (const area of data.effects) {
    if (area.category !== 'boss_mechanic' || !area.anchor || area.endMs <= area.startMs) continue;
    const base = { spellId: area.spellId, source: area.caster, target: area.target ?? null, school: spells[area.spellId]?.school ?? 0, area };
    if (visibleLifetimes.has(`${area.spellId}:area`)) {
      visuals.push({ ...base, start: area.startMs, end: area.endMs, stage: 'area' });
    }
    if (area.endsWithImpact && !area.estimated && (area.shape?.type === 'circle' || area.shape?.type === 'annulus')) {
      visuals.push({ ...base, start: area.endMs, end: area.endMs + CONTACT_MS, stage: 'groundImpact' });
    }
  }
  const nextLaunch = new Map<string, number>();
  const casts = data.casts.filter(cast => (player ? friendly : enemy)(cast.caster))
    .sort((a, b) => (b.launchMs ?? b.endMs) - (a.launchMs ?? a.endMs));
  for (const cast of casts) {
    const { spellId, target } = cast;
    const base = { spellId, source: cast.caster, target, school: spells[spellId]?.school || cast.school || 0 };
    const launched = cast.launchMs ?? cast.endMs;
    const castEnd = cast.outcome === 'completed' ? launched : cast.endMs;
    if (castEnd > cast.startMs) visuals.push({ ...base, stage: 'cast', start: cast.startMs, end: castEnd });
    if (cast.outcome !== 'completed') continue;

    const key = pairKey(cast.caster, spellId);
    const hit = nextContact(cast, spells[spellId], direct, launched, nextLaunch.get(key) ?? Infinity);
    nextLaunch.set(key, launched);
    if (hit?.footprint?.center === 'target') hit.placementTarget = target ?? undefined;
    visuals.push({ ...base, stage: 'launch', start: launched, contact: player && Boolean(hit),
      end: launched + Math.max(LAUNCH_MS, visibleLifetimes.get(`${spellId}:launch`) ?? 0), helpful: hit?.helpful });
    if (spells[spellId]?.hasMissile && hit && hit.start > launched) {
      visuals.push({ ...base, stage: 'travel', start: launched, end: hit.start, helpful: hit.helpful });
    }
  }
  const auras: SpellVisual[] = [];
  for (const aura of data.auras) {
    const playerAura = friendly(aura.source) || aura.sourcePlayer != null;
    if (aura.endMs <= aura.startMs || (player
      ? !playerAura || aura.category === 'other' && !visibleLifetimes.has(`${aura.spellId}:aura`)
      : playerAura || !enemy(aura.source) && aura.category !== 'encounter')) continue;
    auras.push({ spellId: aura.spellId, source: aura.source, target: aura.target, stage: 'aura',
      start: aura.startMs, end: aura.endMs, school: spells[aura.spellId]?.school ?? 0, helpful: aura.buff });
  }
  if (!player) {
    for (const visual of visuals) visual.sourceNpcId = units.get(visual.source)?.npcId;
    for (const aura of auras) aura.sourceNpcId = units.get(aura.source)?.npcId;
  }
  return { actions: intervalIndex(visuals), auras: intervalIndex(auras) };
}

/** A child strike can be logged in the packet immediately after its parent's removal. */
export function bossGroundArea(visual: SpellVisual, areas: readonly EffectInstance[]) {
  const candidates = areas.filter(area => {
    const linked = area.hitSpellIds?.includes(visual.spellId);
    return (area.spellId === visual.spellId || linked)
      && (!visual.source || area.caster === visual.source
        || linked && area.anchor?.type === 'unit' && area.anchor.actor === area.target && area.target === visual.source)
      && area.startMs <= visual.start
      && (visual.start <= area.endMs
        || (visual.stage === 'impact' && linked && visual.start - area.endMs <= LINKED_IMPACT_MS));
  });
  const targeted = candidates.filter(area => area.spellId === visual.spellId && area.target != null && area.target === visual.target);
  return targeted.length === 1 ? targeted[0] : candidates.length === 1 ? candidates[0] : undefined;
}

export function spellGroundPose(data: ReplayData, visual: SpellVisual, now: number, loggedAreas: readonly EffectInstance[],
  onStage: (anchor: EffectInstance['anchor'], time: number) => boolean) {
  const area = visual.area ?? bossGroundArea(visual, loggedAreas);
  if (!area) return null;
  const sample = visual.stage === 'aura' || visual.stage === 'area' ? now : visual.start;
  const time = Math.min(sample, area.endMs);
  if (!onStage(area.anchor, time)) return null;
  const { center, facing } = effectPoseAt(data, area, time);
  return center && !effectMissingDirection(area, facing) ? { ...center, facing: facing ?? undefined } : null;
}

function addActive(visuals: readonly IndexedVisual[], t: number, active: SpellVisual[]) {
  let lo = 0;
  let hi = visuals.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (visuals[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo - 1; i >= 0 && visuals[i].latestEnd > t; i--) {
    if (visuals[i].end > t) active.push(visuals[i]);
  }
}

export function spellVisualsAt(index: SpellVisualIndex, t: number): SpellVisual[] {
  const active: SpellVisual[] = [];
  addActive(index.actions, t, active);
  addActive(index.auras, t, active);
  return active;
}

const SCHOOLS: readonly [number, Rgba][] = [
  [2, [1, .8, .44, 1]], [4, [1, .42, .16, 1]], [8, [.49, .9, .31, 1]],
  [16, [.4, .76, 1, 1]], [32, [.71, .49, 1, 1]], [64, [.94, .47, .95, 1]],
];
export function spellVisualColor(visual: SpellVisual): Rgba {
  if (visual.helpful) return [.37, .91, .69, 1];
  return SCHOOLS.find(([mask]) => visual.school & mask)?.[1] ?? [1, .66, .42, 1];
}

export function appendSpellContactAreas(visuals: readonly SpellVisual[], now: number,
  pointAt: (actor: number, at: number) => SpellVisualPoint | null, decals: Scene3DDecal[], limit: number) {
  const seen = new Set<string>();
  for (const visual of visuals) {
    if (decals.length >= limit) break;
    const { footprint, start } = visual;
    if (!footprint || now >= start + CONTACT_MS) continue;
    const anchor = footprint.center === 'source' ? visual.source : visual.placementTarget;
    if (!anchor) continue;
    const key = `${anchor}:${visual.spellId}`;
    if (seen.has(key)) continue;
    const point = pointAt(anchor, start);
    if (!point || footprint.coneAngle && point.facing == null) continue;
    seen.add(key);
    const [r, g, b] = spellVisualColor(visual);
    decals.push({
      x: point.x, y: point.y, z: point.z + .13, radius: footprint.radius,
      color: [r, g, b, .72 * (1 - (now - start) / CONTACT_MS)], kind: 'harmful',
      estimated: true,
      shape: footprint.coneAngle && point.facing != null
        ? { kind: 'cone', angle: footprint.coneAngle * Math.PI / 180, facing: point.facing }
        : undefined,
    });
  }
}

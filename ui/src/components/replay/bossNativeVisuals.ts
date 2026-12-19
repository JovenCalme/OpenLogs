import type { ReplayData } from '../../api/types';
import { type SpellVisual, type SpellVisualPoint, type SpellVisualStage, loadVisualJson } from './bossVisuals';
import { type EffectSide, effectSide, playerEffectSource } from './effects';
import type { Scene3DUnit, SceneGrip, SceneVector } from './scene3dRenderer';

export type SpellVisualAttachment = SceneGrip & { model: string };

type Emitter = {
  position: SceneVector;
  speed: number;
  speedVariation: number;
  polar: number;
  azimuth: number;
  lifespanMs: number;
  rate: number;
  width: number;
  length: number;
  gravity: number;
  particleSize: number;
  blend: number;
};

type NativeVisual = {
  game: string;
  spellId: number;
  stage: SpellVisualStage;
  encounterId?: number;
  difficultyId?: number;
  casterNpcId?: number;
  mesh: string;
  texture: string;
  anchor?: 'caster' | 'target' | 'ground';
  attachmentId?: number;
  attachment?: SpellVisualAttachment;
  motion?: 'forward' | 'radial';
  scale?: number;
  offset?: SceneVector;
  yaw?: number;
  delayMs?: number;
  zOffset?: number;
  durationMs?: number;
  emitter?: Emitter;
};

const MAX_MODEL_INSTANCES = 80;
const STEM = /^[a-z0-9][a-z0-9-]*$/;
const WHITE = [1, 1, 1, 1] as const;
const assetKey = (side: EffectSide, stem: string, game: string) => `${side}-vfx-${game}-${stem}`;
const key = (spellId: number, stage: SpellVisual['stage']) => `${spellId}:${stage}`;

export async function loadNativeSpellModels(data: ReplayData, game: string, signal: AbortSignal, side: EffectSide = 'boss') {
  const models = new Map<string, NativeVisual[]>();
  const lifetimes = new Map<string, number>();
  const meshes: Record<string, string> = {};
  const textures: Record<string, string> = {};
  const player = side === 'player';
  const classic = game === 'titan' || game === 'pandaria';
  if (game !== 'retail' && game !== 'forever' && (!classic || player)) return { models, lifetimes, meshes, textures };
  const friendly = new Set(data.units.filter(unit => playerEffectSource(unit.kind)).map(unit => unit.actor));
  const ids = new Set<number>();
  for (const cast of data.casts) if (friendly.has(cast.caster) === player) ids.add(cast.spellId);
  for (const aura of data.auras) if ((friendly.has(aura.source) || aura.sourcePlayer != null) === player) ids.add(aura.spellId);
  for (const track of data.spellImpacts ?? []) if (friendly.has(track.source) === player) ids.add(track.spellId);
  const kinds = new Map(data.units.map(unit => [unit.actor, unit.kind]));
  for (const effect of data.effects) if (effectSide(effect, kinds.get(effect.caster)) === side) {
    ids.add(effect.spellId);
    for (const hit of effect.hitSpellIds ?? []) ids.add(hit);
  }
  const root = `replay3d-${side}-vfx/${classic ? `${game}/` : ''}`;
  const manifest = await loadVisualJson<NativeVisual[]>(`${root}manifest.json`, signal);
  const npcs = new Set(data.units.map(unit => unit.npcId));
  for (const model of Array.isArray(manifest) ? manifest : []) {
    if (model.game !== game || !ids.has(model.spellId) || !STEM.test(model.mesh) || !STEM.test(model.texture)) continue;
    if (model.encounterId !== undefined && model.encounterId !== data.encounterId ||
        model.difficultyId !== undefined && model.difficultyId !== data.difficulty ||
        model.casterNpcId !== undefined && !npcs.has(model.casterNpcId)) continue;
    const id = key(model.spellId, model.stage);
    const entries = models.get(id);
    if (entries) entries.push(model);
    else models.set(id, [model]);
    const duration = (model.delayMs ?? 0) + (model.durationMs ?? model.emitter?.lifespanMs ?? 0);
    lifetimes.set(id, Math.max(lifetimes.get(id) ?? 0, Math.min(6_000, duration)));
    if (model.stage === 'launch' && model.anchor === 'ground') {
      const hitKey = key(model.spellId, 'impact');
      lifetimes.set(hitKey, Math.max(lifetimes.get(hitKey) ?? 0, Math.min(6_000, duration)));
    }
    meshes[assetKey(side, model.mesh, model.game)] = `${import.meta.env.BASE_URL}${root}${model.mesh}.json`;
    textures[assetKey(side, model.texture, model.game)] = `${import.meta.env.BASE_URL}${root}${model.texture}.webp`;
  }
  return { models, lifetimes, meshes, textures };
}

type NativeFrame = { models: Scene3DUnit[]; shown: Set<SpellVisual> };
type ActorPoint = (actor: number, at: number, attachment?: SpellVisualAttachment) => SpellVisualPoint | null;
type GroundPoint = (visual: SpellVisual) => SpellVisualPoint | null;

export function spellVisualPosition(visual: SpellVisual, now: number, pointAt: ActorPoint): SpellVisualPoint | null {
  if (visual.stage === 'travel') {
    const from = pointAt(visual.source, visual.start);
    const to = visual.target !== null && pointAt(visual.target, now);
    if (!from || !to) return null;
    const p = (now - visual.start) / (visual.end - visual.start);
    return {
      x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p,
      z: from.z + (to.z - from.z) * p + Math.sin(Math.PI * p) * .6,
      facing: Math.atan2(to.y - from.y, to.x - from.x),
      height: from.height + (to.height - from.height) * p,
    };
  }
  const actor = visual.stage === 'impact' || visual.stage === 'aura' ? visual.target : visual.source;
  const at = visual.stage === 'aura' || visual.stage === 'cast' ? now : visual.start;
  return actor ? pointAt(actor, at) : null;
}

function nativeOrigin(model: NativeVisual, visual: SpellVisual, now: number, pointAt: ActorPoint, groundPoint: GroundPoint) {
  if (model.anchor === 'ground') return groundPoint(visual);
  if (visual.stage === 'travel') {
    const position = spellVisualPosition(visual, now, pointAt);
    return position && { ...position, z: position.z + position.height * .56 };
  }
  if (!model.anchor) return spellVisualPosition(visual, now, pointAt);
  const actor = model.anchor === 'caster' ? visual.source : visual.target;
  const follow = visual.stage === 'cast' || visual.stage === 'aura' || visual.stage === 'area';
  const position = actor ? pointAt(actor, follow ? now : visual.start, model.attachment) : null;
  if (!position) return null;
  const attachToBody = !model.attachment && ((model.attachmentId ?? 0) > 0 || model.stage === 'aura' && model.emitter);
  const [forward, left, up] = model.offset ?? [0, 0, 0];
  const heading = position.facing ?? 0;
  return {
    ...position,
    x: position.x + Math.cos(heading) * forward - Math.sin(heading) * left,
    y: position.y + Math.sin(heading) * forward + Math.cos(heading) * left,
    z: position.z + (attachToBody ? position.height * .52 : .08) + up + (model.zOffset ?? 0),
    facing: heading + (model.yaw ?? 0),
  };
}

const fraction = (value: number) => Math.max(0, Math.min(1, value));
const random = (seed: number) => {
  const value = Math.sin(seed * 78.233) * 43_758.5453;
  return value - Math.floor(value);
};

function emit(model: NativeVisual, emitter: Emitter, visual: SpellVisual, origin: SpellVisualPoint,
  elapsed: number, axis: SceneVector, models: Scene3DUnit[], limit: number, particleLimit: number,
  base: Pick<Scene3DUnit, 'mesh' | 'texture' | 'color' | 'facing'>) {
  const life = Math.max(150, Math.min(3_000, emitter.lifespanMs || 450));
  const rate = Math.max(4, Math.min(52, emitter.rate || 12));
  const interval = 1_000 / rate;
  const step = Math.floor(elapsed / interval);
  const alive = Math.min(step + 1, Math.ceil(life / interval));
  const count = Math.min(particleLimit, alive);
  const angle = origin.facing ?? 0;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const scale = model.scale ?? 1;
  const [emitX, emitY, emitZ] = emitter.position;
  for (let i = 0; i < count && models.length < limit; i++) {
    const emittedStep = step - Math.floor(i * alive / count);
    const age = elapsed - emittedStep * interval;
    if (age >= life) break;
    const seed = emittedStep + visual.spellId * 0.327 + visual.source * 11;
    const speed = (emitter.speed + emitter.speedVariation * (random(seed + 2) * 2 - 1)) * age / 1_000;
    const spread = model.motion === 'forward'
      ? (random(seed) * 2 - 1) * Math.min(Math.PI, Math.abs(emitter.azimuth) || Math.abs(emitter.polar))
      : random(seed) * Math.PI * 2;
    const x = emitX + Math.cos(spread) * speed + (random(seed + 6) - .5) * emitter.length;
    const y = emitY + Math.sin(spread) * speed + (random(seed + 7) - .5) * emitter.width;
    const z = emitZ + (model.motion === 'forward' ? .15 : .45) * Math.abs(speed) * random(seed + 4)
      - emitter.gravity * (age / 1_000) ** 2 * .5;
    const progress = age / life;
    const opacity = .72 * Math.min(fraction(age / 60), 1 - progress);
    if (opacity <= .025) continue;
    models.push({ ...base, x: origin.x + (cos * x - sin * y) * scale,
      y: origin.y + (sin * x + cos * y) * scale, z: origin.z + z * scale,
      opacity, axis, facing: 0, additive: emitter.blend === 4,
      scale: Math.max(.07, emitter.particleSize * scale * (.7 + progress * .72)) });
  }
}

export function showNativeSpellModels(visuals: readonly SpellVisual[], table: ReadonlyMap<string, NativeVisual[]>, now: number, axis: SceneVector,
  pointAt: ActorPoint, groundPoint: GroundPoint, isReady: (mesh: string, texture: string) => boolean,
  side: EffectSide = 'boss'): NativeFrame {
  const models: Scene3DUnit[] = [];
  const shown = new Set<SpellVisual>();
  const seen = new Set<string>();
  const player = side === 'player';
  const limit = player ? 72 : MAX_MODEL_INSTANCES;
  // A burst of raid-wide contacts should leave room for casts and flying missiles.
  const preparing = (visual: SpellVisual) => visual.stage === 'cast' || visual.stage === 'travel';
  const ordered = player ? [...visuals.filter(preparing), ...visuals.filter(visual => !preparing(visual))] : visuals;
  for (const visual of ordered) {
    if (models.length >= limit) break;
    const launch = visual.stage === 'impact' ? table.get(key(visual.spellId, 'launch')) : undefined;
    const bindings = [
      ...table.get(key(visual.spellId, visual.stage)) ?? [],
      ...launch?.filter(model => model.anchor === 'ground') ?? [],
    ].filter(model => model.casterNpcId === undefined || model.casterNpcId === visual.sourceNpcId);
    for (const model of bindings) {
      if (models.length >= limit) break;
      if (model.difficultyId === undefined && bindings.some(entry =>
        entry.difficultyId !== undefined && entry.anchor === model.anchor && entry.stage === model.stage)) continue;
      const elapsed = now - visual.start - (model.delayMs ?? 0);
      const oneShot = visual.stage === 'launch' || visual.stage === 'impact';
      const duration = oneShot ? model.durationMs ?? model.emitter?.lifespanMs ?? visual.end - visual.start
        : visual.end - visual.start;
      if (elapsed < 0 || elapsed >= duration) continue;
      const mesh = assetKey(side, model.mesh, model.game);
      const texture = assetKey(side, model.texture, model.game);
      if (!isReady(mesh, texture)) continue;
      const origin = nativeOrigin(model, visual, now, pointAt, groundPoint);
      if (!origin) continue;
      const anchor = model.anchor === 'ground' ? `${origin.x}:${origin.y}`
        : model.anchor === 'caster' ? visual.source : visual.target ?? visual.source;
      const id = `${visual.spellId}:${model.mesh}:${model.texture}:${visual.stage}:${anchor}`;
      if (seen.has(id)) {
        shown.add(visual);
        continue;
      }
      const base = { mesh, texture, color: WHITE, facing: origin.facing ?? 0 };
      const before = models.length;
      if (model.emitter) {
        emit(model, model.emitter, visual, origin, elapsed, axis, models, limit, player ? 8 : 20, base);
      } else {
        const opacity = .92 * Math.min(1, elapsed / 65, (duration - elapsed) / 120);
        if (opacity > 0) models.push({ ...origin, ...base, opacity, scale: model.scale ?? 1 });
      }
      if (models.length > before) {
        seen.add(id);
        shown.add(visual);
      }
    }
  }
  return { models, shown };
}

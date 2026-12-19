import type { EffectInstance, ReplayData } from '../../api/types';
import type { Scene3DUnit } from './scene3dRenderer';
import type { Scene3DPose } from './scene3dMotion';

const TENTACLE_SLAM = 1227280;
const MUTILATE = 1277027;
const WHITE = [1, 1, 1, 1] as const;
const ROOT = `${import.meta.env.BASE_URL}replay3d-spell-models/`;
type Point = { x: number; y: number; z: number };
type Model = 'tentacle-slam' | 'tentacle-impact' | 'mutilate-cast';
const tag = (name: Model) => `spell-model-${name}`;

const usesNativeSpell = (effect: EffectInstance) => effect.spellId === TENTACLE_SLAM || effect.spellId === MUTILATE;
export const nativeSpellInstances = (data: ReplayData) => data.effects.filter(usesNativeSpell);

export function addSpellModelSources(data: ReplayData, meshes: Record<string, string>, textures: Record<string, string>) {
  const models = new Set<Model>();
  for (const effect of nativeSpellInstances(data)) {
    if (effect.spellId === TENTACLE_SLAM) {
      models.add('tentacle-slam');
      models.add('tentacle-impact');
    } else {
      models.add('mutilate-cast');
    }
  }
  for (const model of models) {
    meshes[tag(model)] = `${ROOT}${model}.json`;
    textures[tag(model)] = `${ROOT}${model}.webp`;
  }
}

export function showSpellModels(effects: readonly EffectInstance[], time: number,
  pointAt: (actor: number, t: number) => Point | null,
  isReady: (key: string) => boolean): Scene3DUnit[] {
  const visuals: Scene3DUnit[] = [];
  for (const effect of effects) {
    if (time < effect.startMs || time >= effect.endMs + 2_350 || effect.endMs <= effect.startMs) continue;
    const elapsed = time - effect.endMs;
    const yaw = (effect.facing ?? 0) + Math.PI / 2;
    const push = (model: Model, point: Point | null, scale: number, facing: number, opacity: number, pose?: Scene3DPose) => {
      const key = tag(model);
      if (point && opacity > .02 && visuals.length < 16 && isReady(key)) {
        visuals.push({ ...point, opacity, scale, color: WHITE, facing, mesh: key, texture: key, pose });
      }
    };
    if (effect.spellId === TENTACLE_SLAM) {
      const age = time - effect.startMs;
      const caster = age < 1_900 && pointAt(effect.caster, effect.startMs);
      if (caster) {
        // The two client visual kits attach two yards to opposite sides.
        const side = effect.caster % 2 ? 2 : -2;
        const point = { x: caster.x - Math.sin(yaw) * side, y: caster.y + Math.cos(yaw) * side, z: caster.z };
        const clip = age >= 1_450 ? 5 : age >= 450 ? 4 : 3;
        const clipTime = clip === 5 ? 1_900 + (age - 1_450) * 1.35 : 100 + (clip === 4 ? (age - 450) * 1.15 : age * 1.2);
        const opacity = .76 * Math.min(1, age / 140, (1_900 - age) / 240);
        push('tentacle-slam', point, .6, yaw, opacity, [0, 0, 0, 0, 0, 0, clip, clipTime]);
      }
      if (effect.endsWithImpact && effect.target != null && elapsed >= 350 && elapsed < 484) {
        const impact = pointAt(effect.target, effect.endMs);
        const point = impact && { ...impact, z: impact.z + .12 };
        push('tentacle-impact', point, 1.8, 0, .84 * Math.min(1, (elapsed - 350) / 34, (484 - elapsed) / 34));
      }
    } else if (effect.endsWithImpact && elapsed >= 0 && elapsed < 1_334 && effect.facing != null) {
      const caster = pointAt(effect.caster, effect.endMs);
      const point = caster && { ...caster, z: caster.z + 1 };
      const opacity = .46 * Math.min(1, elapsed / 48, (1_334 - elapsed) / 930);
      for (const offset of [-Math.PI / 18, 0, Math.PI / 18]) push('mutilate-cast', point, 1, yaw + offset, opacity);
    }
    if (visuals.length === 16) break;
  }
  return visuals;
}

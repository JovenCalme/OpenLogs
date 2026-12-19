import type { ReplayData } from '../../api/types';
import { type Camera, toScreen } from './camera';
import type { EffectSide } from './effects';
import { loadNativeSpellModels, showNativeSpellModels } from './bossNativeVisuals';
import { type SpellVisual, type SpellVisualPoint, indexSpellVisuals, loadVisualSpells, spellGroundPose, spellVisualsAt } from './bossVisuals';
import { drawCombatSpellEffects } from './scene3dCombatEffects';
import { type StageIndex, effectAnchorOnStage, onOtherFloor, onStageRegion, placeUnit, stageImage } from './stageDraw';

export function mapSpellEffects(data: ReplayData, index: StageIndex, game: string, invalidate: () => void) {
  const controller = new AbortController();
  const layers = new Map<EffectSide, {
    index: ReturnType<typeof indexSpellVisuals>;
    bindings: Awaited<ReturnType<typeof loadNativeSpellModels>>;
  }>();
  const loggedAreas = data.effects.filter(effect => effect.anchor && !effect.estimated);
  for (const side of ['boss', 'player'] as const) {
    void Promise.all([loadVisualSpells(game, controller.signal, side), loadNativeSpellModels(data, game, controller.signal, side)])
      .then(([spells, bindings]) => {
        if (controller.signal.aborted) return;
        layers.set(side, { index: indexSpellVisuals(data, spells, bindings.lifetimes, side), bindings });
        invalidate();
      });
  }

  const pointAt = (actor: number, time: number): SpellVisualPoint | null => {
    const stage = index.byActor.get(actor);
    if (!stage || onOtherFloor(index, stage, time)) return null;
    const point = placeUnit(stage, time);
    return point && !point.dead && !point.stale && onStageRegion(index, point)
      ? { ...point, z: 0, height: 0 } : null;
  };

  return {
    draw(ctx: CanvasRenderingContext2D, camera: Camera, width: number, height: number, now: number,
      show: (side: EffectSide) => boolean) {
      const project = ({ x, y }: SpellVisualPoint) => {
        const [sx, sy] = toScreen(camera, x, y, width, height);
        return { x: sx, y: sy };
      };
      const canPlace: Parameters<typeof spellGroundPose>[4] = (anchor, time) => effectAnchorOnStage(index, anchor, time);
      const ground = (visual: SpellVisual) => {
        const point = spellGroundPose(data, visual, now, loggedAreas, canPlace);
        return point && onStageRegion(index, point) ? { ...point, z: 0, height: 0 } : null;
      };
      for (const [side, layer] of layers) {
        if (!show(side)) continue;
        const image = (texture: string) => {
          const url = layer.bindings.textures[texture];
          return url ? stageImage(url, invalidate) : null;
        };
        const active = spellVisualsAt(layer.index, now);
        const native = showNativeSpellModels(active, layer.bindings.models, now, [0, 0, 1], pointAt, ground,
          (mesh, texture) => mesh.endsWith('-particle-quad') && Boolean(image(texture)), side);
        ctx.save();
        for (const model of native.models) {
          if (!model.texture) continue;
          const bitmap = image(model.texture);
          if (!bitmap) continue;
          const [x, y] = toScreen(camera, model.x, model.y, width, height);
          const size = Math.max(1, model.scale * camera.scale);
          const square = Math.max(bitmap.naturalWidth, bitmap.naturalHeight);
          const w = size * bitmap.naturalWidth / square;
          const h = size * bitmap.naturalHeight / square;
          ctx.globalCompositeOperation = model.additive ? 'lighter' : 'source-over';
          ctx.globalAlpha = (model.opacity ?? 1) * .8;
          ctx.drawImage(bitmap, x - w / 2, y - h / 2, w, h);
        }
        ctx.restore();
        drawCombatSpellEffects(ctx, active, now, pointAt, project, native.shown, ground);
      }
    },
    dispose: () => controller.abort(),
  };
}

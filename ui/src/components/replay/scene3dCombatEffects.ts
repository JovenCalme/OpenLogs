import type { ReplayData } from '../../api/types';
import { spellVisualPosition } from './bossNativeVisuals';
import { type SpellVisual, type SpellVisualPoint, spellVisualColor } from './bossVisuals';

type Style = 'melee' | 'shot';
type Point = { x: number; y: number };
type Visual = {
  source: number; target: number; start: number; end: number; impact: number;
  style: Style; missed?: boolean; latestEnd: number;
};

const MAX_VISIBLE = 32;

export function indexWeaponEffects(data: ReplayData): Visual[] {
  const effects: Visual[] = [];
  for (const hit of data.weaponHits ?? []) {
    effects.push({ ...hit, start: Math.max(0, hit.t - (hit.ranged ? 190 : 0)), end: hit.t + (hit.ranged ? 85 : 210),
      impact: hit.t, style: hit.ranged ? 'shot' : 'melee', latestEnd: 0 });
  }
  effects.sort((a, b) => a.start - b.start);
  let latestEnd = 0;
  for (const effect of effects) effect.latestEnd = latestEnd = Math.max(latestEnd, effect.end);
  return effects;
}

const fraction = (value: number) => Math.max(0, Math.min(1, value));
const lerp = (from: Point, to: Point, progress: number) => ({
  x: from.x + (to.x - from.x) * progress,
  y: from.y + (to.y - from.y) * progress,
});

export function drawWeaponEffects(ctx: CanvasRenderingContext2D, effects: Visual[], time: number,
  point: (actor: number, t: number, source: boolean) => Point | null) {
  let lo = 0;
  let hi = effects.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (effects[mid].start <= time) lo = mid + 1;
    else hi = mid;
  }
  ctx.save();
  ctx.lineCap = 'round';
  const seen = new Set<string>();
  for (let i = lo - 1; i >= 0 && effects[i].latestEnd > time && seen.size < MAX_VISIBLE; i--) {
    const effect = effects[i];
    const key = `${effect.source}:${effect.style}`;
    if (time >= effect.end || seen.has(key)) continue;
    const { source, target, start, impact, end, style } = effect;
    const launch = point(source, start, true);
    const destination = source === target ? launch : point(target, Math.min(time, impact), false);
    if (!launch || !destination) continue;
    seen.add(key);
    if (style === 'melee') {
      drawSlash(ctx, launch, destination, fraction((time - start) / (end - start)), Boolean(effect.missed));
    } else if (time < impact) {
      const progress = (time - start) / (impact - start);
      drawTrail(ctx, lerp(launch, destination, progress), lerp(launch, destination, Math.max(0, progress - .24)),
        '#ffdda0', false);
    } else if (!effect.missed) {
      const decay = fraction((end - time) / (end - impact));
      drawFlash(ctx, destination, '#ffdda0', 3 + 5 * (1 - decay), decay * .72);
    }
  }
  ctx.restore();
}

function drawFlash(ctx: CanvasRenderingContext2D, at: Point, color: string, radius: number, alpha: number) {
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha * .22;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius, 0, 2 * Math.PI);
  ctx.fill();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(at.x, at.y, radius * .36, 0, 2 * Math.PI);
  ctx.fill();
}

function drawTrail(ctx: CanvasRenderingContext2D, head: Point, tail: Point, tint: string, spell: boolean) {
  ctx.beginPath();
  ctx.moveTo(tail.x, tail.y);
  ctx.lineTo(head.x, head.y);
  ctx.strokeStyle = tint;
  ctx.lineWidth = spell ? 4 : 2.4;
  ctx.globalAlpha = .72;
  ctx.stroke();
  if (spell) drawFlash(ctx, head, tint, 5, .95);
}

function drawSlash(ctx: CanvasRenderingContext2D, source: Point, target: Point, progress: number, missed: boolean) {
  const angle = Math.atan2(target.y - source.y, target.x - source.x);
  const radius = Math.min(23, Math.max(8, Math.hypot(target.x - source.x, target.y - source.y) * .44));
  const position = lerp(source, target, .7);
  const sweep = angle - 1.05 + progress * 1.72;
  ctx.beginPath();
  ctx.arc(position.x, position.y, radius, sweep - .43, sweep + .26);
  ctx.strokeStyle = missed ? '#b7c1c9' : '#fff0ce';
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = (1 - progress) * (missed ? .44 : .88);
  ctx.stroke();
}

/** Position-only cues for combat events with no loaded native asset. */
export function drawCombatSpellEffects(ctx: CanvasRenderingContext2D, visuals: readonly SpellVisual[], now: number,
  pointAt: (actor: number, at: number) => SpellVisualPoint | null, project: (point: SpellVisualPoint) => Point | null,
  nativeShown: ReadonlySet<SpellVisual>, groundPoint?: (visual: SpellVisual) => SpellVisualPoint | null) {
  const seen = new Set<string>();
  const elevated = (point: SpellVisualPoint) => ({ ...point, z: point.z + Math.max(.25, point.height * .54) });
  ctx.save();
  ctx.lineCap = 'round';
  for (const visual of visuals) {
    if (seen.size >= MAX_VISIBLE || nativeShown.has(visual) || visual.contact || visual.stage === 'area') continue;
    const targetStage = visual.stage === 'impact' || visual.stage === 'aura';
    const groundImpact = visual.stage === 'groundImpact';
    const ground = groundImpact ? groundPoint?.(visual) : null;
    const id = ground ? `${ground.x}:${ground.y}:groundImpact` : `${targetStage ? visual.target : visual.source}:${visual.stage}`;
    if (seen.has(id)) continue;
    const origin = groundImpact ? ground : spellVisualPosition(visual, now, pointAt);
    const screen = origin && project(groundImpact ? origin : elevated(origin));
    if (!screen) continue;
    seen.add(id);
    const [r, g, b] = spellVisualColor(visual);
    const color = `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
    const age = now - visual.start;
    if (visual.stage === 'travel') {
      const previous = spellVisualPosition(visual, Math.max(visual.start, now - 100), pointAt);
      const tail = previous && project(elevated(previous));
      if (tail) drawTrail(ctx, screen, tail, color, true);
    } else if (visual.stage === 'aura') {
      const pulse = .5 + .5 * Math.sin(age * .006);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = .45 + .24 * pulse;
      ctx.beginPath();
      const phase = age * .003;
      ctx.ellipse(screen.x, screen.y, 7 + pulse * 2, 4 + pulse, 0, phase, phase + 1.6 * Math.PI);
      ctx.stroke();
    } else if (visual.stage === 'cast') {
      const pulse = .5 + .5 * Math.sin(age * .02);
      drawFlash(ctx, screen, color, 7 + 3 * pulse, .38 + .35 * pulse);
    } else {
      const fade = 1 - fraction(age / (visual.periodic ? 210 : 430));
      const radius = visual.periodic ? 5 : visual.stage === 'launch' ? 9 : 12;
      drawFlash(ctx, screen, color, radius * (1.28 - fade * .28), fade * .86);
      if (!visual.periodic && (visual.stage === 'impact' || groundImpact) && fade > 0) {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = fade * .7;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, radius * (1.4 - fade), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

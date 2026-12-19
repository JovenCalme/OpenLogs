import type { ReplayCast, ReplaySwingTrack, ReplayTrack } from '../../api/types';
import { deathAt, STALE_MS } from './playback';
import type { PlacedUnit } from './stageDraw';

/** Procedural motion, fall progress, body shape, native clip index and clip time in ms. */
export type Scene3DPose = readonly [number, number, number, number, number, number, number, number];

type TimeSpan = { start: number; end: number; latestEnd: number };
type Release = { t: number; prepared: boolean };
type CombatMotion = { casts: TimeSpan[]; releases: Release[]; swings: readonly number[] };

function lastAt<T>(items: readonly T[], t: number, timeOf: (item: T) => number) {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (timeOf(items[mid]) <= t) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

const timestamp = (value: number) => value;
const startOf = (span: TimeSpan) => span.start;
const releaseTime = (release: Release) => release.t;
const MAGIC_CLASSES = new Set([5, 7, 8, 9, 13]);
const unitFraction = (value: number) => Math.min(1, Math.max(0, value));
const ease = (t: number) => unitFraction(t) ** 2 * (3 - 2 * unitFraction(t));

/** Index casts once. Lookups work at any timeline position without accumulating pose state. */
export function indexScene3DCombat(casts: readonly ReplayCast[], swings: readonly ReplaySwingTrack[] = []) {
  const combat = new Map<number, CombatMotion>();
  for (const { actor, t } of swings) combat.set(actor, { casts: [], releases: [], swings: t });
  for (const cast of casts) {
    let motion = combat.get(cast.caster);
    if (!motion) {
      motion = { casts: [], releases: [], swings: [] };
      combat.set(cast.caster, motion);
    }
    if (cast.endMs > cast.startMs) motion.casts.push({ start: cast.startMs, end: cast.endMs, latestEnd: cast.endMs });
    if (cast.outcome === 'completed') motion.releases.push({ t: cast.endMs, prepared: cast.endMs > cast.startMs });
  }
  for (const { casts: channels, releases } of combat.values()) {
    channels.sort((a, b) => a.start - b.start);
    releases.sort((a, b) => a.t - b.t);
    let latest = -Infinity;
    for (const span of channels) span.latestEnd = latest = Math.max(latest, span.end);
  }
  return combat;
}

function chargeAt(casts: readonly TimeSpan[], t: number) {
  for (let i = lastAt(casts, t, startOf); i >= 0 && casts[i].latestEnd > t; i--) {
    const span = casts[i];
    if (span.end > t) return ease((t - span.start) / 160) * ease((span.end - t) / 90);
  }
  return 0;
}

function movementAt(track: ReplayTrack, t: number) {
  const i = lastAt(track.t, t, timestamp);
  if (i < 0 || i + 1 >= track.t.length) return 0;
  const gap = track.t[i + 1] - track.t[i];
  if (gap <= 0 || gap > STALE_MS || (track.map[i] && track.map[i + 1] && track.map[i] !== track.map[i + 1])) return 0;
  const speed = Math.hypot(track.x[i + 1] - track.x[i], track.y[i + 1] - track.y[i]) * 1000 / gap;
  return speed > 28 ? 0 : unitFraction((speed - 0.55) / 5.45);
}

export function scene3DPose(combat: ReadonlyMap<number, CombatMotion>, entry: Pick<PlacedUnit, 'stage' | 'dead' | 'stale'>, t: number): Scene3DPose {
  const { unit, track, deaths } = entry.stage;
  const body = unit.kind === 'boss' ? 2 : unit.kind === 'pet' ? 3 : 1;
  if (entry.dead) {
    const death = deathAt(deaths, t);
    const elapsed = death ? t - death.t : 10_000;
    return [0, 0, 0, 0, ease(elapsed / 410), body, 5, elapsed];
  }

  const motion = combat.get(unit.actor);
  const charge = motion ? chargeAt(motion.casts, t) : 0;
  const lastRelease = motion?.releases[lastAt(motion.releases, t, releaseTime)];
  const lastSwing = motion?.swings[lastAt(motion.swings, t, timestamp)] ?? -Infinity;
  const releaseAge = t - Math.max(lastSwing, lastRelease?.t ?? -Infinity);
  const releaseSpan = body === 2 ? 570 : 370;
  const release = ease(releaseAge / 64) * (1 - ease((releaseAge - 64) / (releaseSpan - 64)));
  const movement = entry.stale ? 0 : movementAt(track, t);
  const phase = t * (body === 2 ? 0.0074 : 0.0126) + unit.actor * 2.39996;
  const stride = movement ? movement * Math.sin(phase) : 0;
  const breathing = Math.sin(t * (body === 2 ? 0.0033 : 0.0048) + unit.actor * 2.39996);
  let clip = movement > .15 ? 1 : 0;
  let clipTime = t + unit.actor * 719;
  if (charge > 0.05) clip = 2;
  else if (releaseAge < (body === 2 ? 740 : 540)) {
    const spell = lastRelease && lastRelease.t >= lastSwing && (lastRelease.prepared || MAGIC_CLASSES.has(unit.classId ?? 0));
    clip = spell ? 3 : 4;
    clipTime = 70 + releaseAge * 1.25;
  }
  return [
    stride,
    breathing * 0.008 + movement * 0.035 * Math.abs(Math.cos(phase)),
    movement * 0.15 - charge * 0.23 + release * (body === 2 ? 0.41 : 0.5),
    stride * 0.10 - charge * 0.23 + release * (body === 2 ? 0.57 : 0.73),
    0,
    body,
    clip,
    clipTime,
  ];
}

import type { DeathSignal, Outcome } from '../../api/types';

export const WIPE_WAVE_WINDOW_MS = 3_000;
export const WIPE_EARLIER_WINDOW_MS = 20_000;
export const GROUP_DAMAGE_MARGIN_MS = 1_500;
export const DEATH_CHAIN_WINDOW_MS = 10_000;

export interface WipeInput<T extends DeathSignal = DeathSignal> {
  outcome: Outcome;
  durationMs: number;
  rosterSize: number;
  /** Omit if only partial data or no death evidence was available. */
  deaths?: readonly T[];
}

export interface WipeSpellCount {
  spellId: number;
  env: boolean;
  count: number;
}

interface WipeWave<T extends DeathSignal> {
  startMs: number;
  endMs: number;
  deaths: T[];
  casualties: number;
  killingBlows: WipeSpellCount[];
}

interface WipeDiagnosis<T extends DeathSignal> {
  firstDeath: T | null;
  wave: WipeWave<T> | null;
  earlierDeaths: T[];
  earlierClues: WipeSpellCount[];
  deathDataAvailable: boolean;
}

interface WipeRecurrence extends Pick<WipeSpellCount, 'spellId' | 'env'> {
  pulls: number;
  casualties: number;
}

const byTime = (a: DeathSignal, b: DeathSignal): number => a.t - b.t;
const spellKey = (spellId: number, environmental: boolean): string => `${spellId}:${environmental}`;

function spellCounts(deaths: readonly DeathSignal[], includePriorDamage: boolean): WipeSpellCount[] {
  const observations = new Map<string, { spellId: number; env: boolean; players: Set<number> }>();
  for (const death of deaths) {
    const hits = death.killingBlow ? [death.killingBlow] : [];
    if (includePriorDamage) hits.push(...death.damageLast5s);
    for (const { spellId, environmental } of hits) {
      const key = spellKey(spellId, environmental);
      let row = observations.get(key);
      if (!row) {
        row = { spellId, env: environmental, players: new Set<number>() };
        observations.set(key, row);
      }
      row.players.add(death.player);
    }
  }
  return [...observations.values()]
    .map(({ spellId, env, players }) => ({ spellId, env, count: players.size }))
    .sort((a, b) => b.count - a.count || a.spellId - b.spellId || Number(a.env) - Number(b.env));
}

function findWave<T extends DeathSignal>(deaths: readonly T[], durationMs: number, rosterSize: number): WipeWave<T> | null {
  const lastByPlayer = new Map<number, T>();
  for (const death of deaths) lastByPlayer.set(death.player, death);
  const terminal = [...lastByPlayer.values()].filter((death) => {
    const recovery = death.deadUntil ?? death.resurrectedAt;
    return recovery === null || recovery > durationMs;
  }).sort(byTime);

  // Count distinct final-life deaths within a compact window. A tie favors
  // tighter clustering, then the later wave. Late stragglers cannot erase it.
  const minimumCasualties = Math.max(2, Math.ceil(rosterSize / 5));
  let bestStart = 0;
  let bestSize = 0;
  let bestSpan = Infinity;
  let end = 0;
  for (let start = 0; start < terminal.length; start++) {
    while (end < terminal.length && terminal[end].t - terminal[start].t <= WIPE_WAVE_WINDOW_MS) end++;
    const size = end - start;
    const span = terminal[end - 1].t - terminal[start].t;
    if (size > bestSize || (size === bestSize && span <= bestSpan)) {
      bestStart = start;
      bestSize = size;
      bestSpan = span;
    }
  }
  if (bestSize < minimumCasualties) return null;

  const waveDeaths = terminal.slice(bestStart, bestStart + bestSize);
  return {
    startMs: waveDeaths[0].t,
    endMs: waveDeaths[bestSize - 1].t,
    deaths: waveDeaths,
    casualties: bestSize,
    killingBlows: spellCounts(waveDeaths, false),
  };
}

export function diagnoseWipe<T extends DeathSignal>(input: WipeInput<T>): WipeDiagnosis<T> {
  const { outcome, durationMs, rosterSize } = input;
  const deaths = (input.deaths ?? []).filter((death) => death.t >= 0 && death.t <= durationMs).sort(byTime);
  const wave = outcome === 'wipe' ? findWave(deaths, durationMs, rosterSize) : null;
  const earlierDeaths = wave ? deaths.filter((death) => death.t < wave.startMs && death.t >= wave.startMs - WIPE_EARLIER_WINDOW_MS) : [];
  return {
    firstDeath: deaths[0] ?? null,
    wave,
    earlierDeaths,
    earlierClues: spellCounts(earlierDeaths, true),
    deathDataAvailable: input.deaths !== undefined,
  };
}

export interface DamageEvidenceWindow {
  kind: 'nearDeath' | 'wave' | 'whole';
  anchorMs: number;
  startMs: number;
  endMs: number;
  deaths: number;
}

export function damageEvidenceWindows(deaths: readonly DeathSignal[], durationMs: number,
  wave: Pick<WipeWave<DeathSignal>, 'startMs' | 'endMs' | 'casualties'> | null): DamageEvidenceWindow[] {
  const ordered = deaths.filter(death => death.t >= 0 && death.t <= durationMs).sort(byTime);
  if (!ordered.length) return durationMs > 0 ? [{ kind: 'whole', anchorMs: 0, startMs: 0, endMs: durationMs, deaths: 0 }] : [];
  const windows: DamageEvidenceWindow[] = [];
  const anchor = wave ? ordered.find(death => {
    const delta = wave.startMs - death.t;
    return delta > GROUP_DAMAGE_MARGIN_MS && delta <= DEATH_CHAIN_WINDOW_MS;
  }) : ordered[0];
  if (anchor) {
    const chain = ordered.filter(death => death.t >= anchor.t && death.t <= anchor.t + DEATH_CHAIN_WINDOW_MS);
    windows.push({ kind: 'nearDeath', anchorMs: anchor.t,
      startMs: Math.max(0, anchor.t - GROUP_DAMAGE_MARGIN_MS),
      endMs: Math.min(durationMs, anchor.t + GROUP_DAMAGE_MARGIN_MS + 1),
      deaths: new Set(chain.map(death => death.player)).size });
  }
  if (wave) windows.push({ kind: 'wave', anchorMs: wave.startMs,
    startMs: Math.max(0, wave.startMs - GROUP_DAMAGE_MARGIN_MS),
    endMs: Math.min(durationMs, wave.endMs + 1), deaths: wave.casualties });
  return windows.filter(({ startMs, endMs }) => endMs > startMs);
}

function recurrence(pulls: readonly WipeSpellCount[][]): WipeRecurrence[] {
  const spells = new Map<string, WipeRecurrence>();
  for (const counts of pulls) {
    for (const { spellId, env, count } of counts) {
      const key = spellKey(spellId, env);
      const previous = spells.get(key);
      spells.set(key, { spellId, env, pulls: (previous?.pulls ?? 0) + 1, casualties: (previous?.casualties ?? 0) + count });
    }
  }
  return [...spells.values()].sort((a, b) => b.pulls - a.pulls || b.casualties - a.casualties || a.spellId - b.spellId || Number(a.env) - Number(b.env));
}

export function summarizeWipes(inputs: readonly WipeInput[]) {
  const wipes = inputs.filter(({ outcome }) => outcome === 'wipe').map(diagnoseWipe);
  const waves = wipes.flatMap(({ wave }) => wave ? [wave] : []);
  return {
    wipeCount: wipes.length,
    withWaveCount: waves.length,
    withDeathDataCount: wipes.filter(({ deathDataAvailable }) => deathDataAvailable).length,
    earlierClues: recurrence(wipes.map(({ earlierClues }) => earlierClues)),
    waveBlows: recurrence(waves.map(({ killingBlows }) => killingBlows)),
  };
}

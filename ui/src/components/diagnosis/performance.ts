import type { DamageReport, DeathEntry, HealingReport, PlayerRef, Role } from '../../api/types';

export const performanceRules = {
  minimumWindowMs: 30_000,
  minimumAliveRatio: 0.8,
  maximumAliveRatioDifference: 0.1,
  minimumPeers: 2,
  minimumRoleCoverage: 0.8,
  reviewGapPct: 25,
};

type PerformanceDeath = Pick<DeathEntry, 'player' | 't' | 'resurrectedAt'> & { deadUntil?: number | null };
type Damage = Pick<DamageReport, 'durationMs' | 'roster' | 'players' | 'raidVehicleDamage'>;
type Healing = Pick<HealingReport, 'durationMs' | 'roster' | 'players'>;

interface RaidPerformanceInput {
  players: readonly PlayerRef[];
  deaths: readonly PerformanceDeath[];
  absentMs?: ReadonlyMap<number, number>;
  /** Reports and deaths must all describe this pull. Report filters must start at 0. */
  durationMs: number;
  damage: Damage | null;
  healing: Healing | null;
}

interface Contribution {
  amount: number;
  healing: number | null;
  absorbs: number | null;
  overhealPct: number | null;
}

export interface RaidPerformanceBenchmark {
  kind: 'spec' | 'role';
  peers: number;
  perSecond: number;
  /** Percent difference from the median, negative for a lower rate. */
  differencePct: number;
}

export interface RaidPerformanceRow {
  player: PlayerRef;
  /** Missing rows from the report have no recorded contribution. */
  amount: number | null;
  perSecond: number | null;
  healing: number | null;
  absorbs: number | null;
  overhealPct: number | null;
  /** An estimate based on the death and return-to-life times in the log. */
  aliveMs: number;
  deathCount: number;
  benchmark: RaidPerformanceBenchmark | null;
  eligibleForReview: boolean;
  needsReview: boolean;
}

export interface RaidPerformanceCoverage {
  status: 'ready' | 'unavailable' | 'window_mismatch';
  rolePlayers: number;
  recordedRolePlayers: number;
}

export interface RaidPerformance {
  durationMs: number;
  raidVehicleDamage: number;
  vehicleDominant: boolean;
  damage: RaidPerformanceRow[];
  healing: RaidPerformanceRow[];
  coverage: {
    damage: RaidPerformanceCoverage;
    healing: RaidPerformanceCoverage;
    unclassifiedPlayers: number;
  };
}

function survival(deaths: readonly PerformanceDeath[], durationMs: number) {
  const ordered = deaths.filter(({ t }) => t >= 0 && t < durationMs).sort((a, b) => a.t - b.t);
  let downtime = 0;
  let previousEnd = 0;
  for (const death of ordered) {
    const revival = death.deadUntil ?? death.resurrectedAt;
    const end = revival != null && revival >= death.t ? Math.min(revival, durationMs) : durationMs;
    downtime += Math.max(0, end - Math.max(previousEnd, death.t));
    previousEnd = Math.max(end, previousEnd);
  }
  return { aliveMs: durationMs - downtime, deathCount: ordered.length };
}

function median(rates: number[]) {
  const sorted = rates.sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function compare(
  rows: RaidPerformanceRow[],
  role: Role,
  durationMs: number,
  coverage: RaidPerformanceCoverage,
) {
  if (durationMs < performanceRules.minimumWindowMs) return;
  const minimumAliveMs = durationMs * performanceRules.minimumAliveRatio;
  const maximumAliveDifference = durationMs * performanceRules.maximumAliveRatioDifference;
  const recorded = rows.filter(row => row.player.role === role && row.aliveMs >= minimumAliveMs && row.perSecond !== null);
  const sufficientCoverage = coverage.recordedRolePlayers >= coverage.rolePlayers * performanceRules.minimumRoleCoverage;
  for (const row of recorded) {
    const peers = recorded.filter(peer => peer !== row && Math.abs(peer.aliveMs - row.aliveMs) <= maximumAliveDifference);
    const sameSpec = peers.filter(peer => !!row.player.specId && peer.player.specId === row.player.specId);
    const exactSpec = sameSpec.length >= performanceRules.minimumPeers;
    const sample = exactSpec ? sameSpec : peers;
    if (sample.length < performanceRules.minimumPeers) continue;
    const rate = median(sample.map(peer => peer.perSecond ?? 0));
    if (rate <= 0 || row.perSecond === null) continue;
    const differencePct = (row.perSecond - rate) / rate * 100;
    row.benchmark = { kind: exactSpec ? 'spec' : 'role', peers: sample.length, perSecond: rate, differencePct };
    row.eligibleForReview = sufficientCoverage;
    row.needsReview = row.eligibleForReview && differencePct <= -performanceRules.reviewGapPct;
  }
}

function contributions<T extends Damage | Healing>(
  roster: readonly PlayerRef[],
  durationMs: number,
  deaths: Map<number, PerformanceDeath[]>,
  role: Role,
  report: T | null,
  metric: (row: T['players'][number]) => Contribution,
  absentMs?: ReadonlyMap<number, number>,
  comparePlayers = true,
) {
  const rolePlayers = roster.filter(player => player.role === role).length;
  const coverage: RaidPerformanceCoverage = { status: 'unavailable', rolePlayers, recordedRolePlayers: 0 };
  if (report && report.durationMs !== durationMs) coverage.status = 'window_mismatch';
  if (!report || coverage.status === 'window_mismatch' || durationMs === 0) return { rows: [], coverage };
  coverage.status = 'ready';

  const recorded = new Map(report.players.map(row => [row.player, metric(row)] as const));
  const rows: RaidPerformanceRow[] = [];
  for (const player of roster) {
    const value = recorded.get(player.actorId);
    if (!value && player.role !== role) continue;
    if (value && player.role === role) coverage.recordedRolePlayers += 1;
    const life = survival(deaths.get(player.actorId) ?? [], durationMs);
    rows.push({
      player,
      amount: value?.amount ?? null,
      perSecond: value ? value.amount * 1000 / durationMs : null,
      healing: value?.healing ?? null,
      absorbs: value?.absorbs ?? null,
      overhealPct: value?.overhealPct ?? null,
      deathCount: life.deathCount,
      aliveMs: Math.max(0, life.aliveMs - (absentMs?.get(player.actorId) ?? 0)),
      benchmark: null,
      eligibleForReview: false,
      needsReview: false,
    });
  }
  if (comparePlayers) compare(rows, role, durationMs, coverage);
  rows.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || a.player.actorId - b.player.actorId);
  return { rows, coverage };
}

export function analyzeRaidPerformance({ players, deaths, absentMs, durationMs, damage, healing }: RaidPerformanceInput): RaidPerformance {
  const seenPlayers = new Map<number, PlayerRef>();
  for (const player of players) seenPlayers.set(player.actorId, player);
  for (const report of [damage, healing]) {
    if (report?.durationMs !== durationMs) continue;
    for (const player of report.roster) {
      if (!seenPlayers.has(player.actorId)) seenPlayers.set(player.actorId, player);
    }
  }
  const roster = [...seenPlayers.values()];
  const deathsByPlayer = new Map<number, PerformanceDeath[]>();
  for (const death of deaths) {
    const playerDeaths = deathsByPlayer.get(death.player) ?? [];
    playerDeaths.push(death);
    deathsByPlayer.set(death.player, playerDeaths);
  }

  const raidVehicleDamage = damage?.durationMs === durationMs ? damage.raidVehicleDamage ?? 0 : 0;
  const playerDamage = damage?.players.reduce((sum, row) => sum + row.total, 0) ?? 0;
  const vehicleDominant = raidVehicleDamage > playerDamage;
  const damageResult = contributions(roster, durationMs, deathsByPlayer, 'damage', damage, row => ({
    amount: row.total,
    healing: null,
    absorbs: null,
    overhealPct: null,
  }), absentMs, !vehicleDominant);
  const healingResult = contributions(roster, durationMs, deathsByPlayer, 'healer', healing, row => {
    const attempted = row.healing + row.overheal;
    return {
      amount: row.healing + row.absorbs,
      healing: row.healing,
      absorbs: row.absorbs,
      overhealPct: attempted > 0 ? row.overheal / attempted * 100 : null,
    };
  }, absentMs);
  return {
    durationMs,
    raidVehicleDamage,
    vehicleDominant,
    damage: damageResult.rows,
    healing: healingResult.rows,
    coverage: {
      damage: damageResult.coverage,
      healing: healingResult.coverage,
      unclassifiedPlayers: roster.filter(player => player.role === null).length,
    },
  };
}

export function reviewFirst(a?: RaidPerformanceRow, b?: RaidPerformanceRow) {
  return Number(!!b?.needsReview) - Number(!!a?.needsReview)
    || (a?.needsReview ? (a.benchmark?.differencePct ?? 0) - (b?.benchmark?.differencePct ?? 0) : 0);
}

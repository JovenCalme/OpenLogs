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

interface PeerComparison {
  kind: 'spec' | 'role' | 'team';
  peers: number;
  perSecond: number;
  /** Percent difference from the median, negative for a lower rate. */
  differencePct: number;
}

export interface RaidPerformanceBenchmark extends PeerComparison {
  referenceOnly?: boolean;
  /** A contribution comparison includes time spent dead in the selected window. */
  contribution?: { alivePct: number; other: PeerComparison | null };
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

export function survival(deaths: readonly PerformanceDeath[], durationMs: number) {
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

export type PeerRow = Pick<RaidPerformanceRow, 'player' | 'perSecond' | 'aliveMs' | 'benchmark' | 'eligibleForReview' | 'needsReview'>;

function benchmark(row: PeerRow, peers: PeerRow[], referenceOnly: boolean): RaidPerformanceBenchmark | null {
  if (row.perSecond === null || !peers.length) return null;
  const sameRole = peers.filter(peer => row.player.role && peer.player.role === row.player.role);
  const sameSpec = sameRole.filter(peer => row.player.specId && peer.player.specId === row.player.specId);
  const kind = sameSpec.length >= performanceRules.minimumPeers ? 'spec' : sameRole.length ? 'role' : 'team';
  const sample = kind === 'spec' ? sameSpec : kind === 'role' ? sameRole : peers;
  return compareSample(row, sample, kind, referenceOnly);
}

function compareSample(row: PeerRow, sample: PeerRow[], kind: RaidPerformanceBenchmark['kind'], referenceOnly = false): RaidPerformanceBenchmark | null {
  if (row.perSecond === null || sample.length < (referenceOnly ? 1 : performanceRules.minimumPeers)) return null;
  const rate = median(sample.map(peer => peer.perSecond ?? 0));
  if (rate <= 0) return null;
  return { kind, peers: sample.length, perSecond: rate, differencePct: (row.perSecond - rate) / rate * 100, referenceOnly };
}

function reviewContribution(contributors: PeerRow[], durationMs: number) {
  for (const row of contributors) {
    // Keep any existing diagnosis and its survival-matched comparison intact.
    if (row.needsReview) continue;
    const peers = contributors.filter(peer => peer !== row);
    const role = compareSample(row, peers, 'role');
    const spec = row.player.specId
      ? compareSample(row, peers.filter(peer => peer.player.specId === row.player.specId), 'spec') : null;
    const primary = spec && (!role || spec.differencePct <= role.differencePct) ? spec : role;
    if (!primary || primary.differencePct > -performanceRules.reviewGapPct) continue;
    row.benchmark = { ...primary, contribution: {
      alivePct: 100 * row.aliveMs / durationMs, other: primary === spec ? role : spec,
    } };
    row.eligibleForReview = true;
    row.needsReview = true;
  }
}

export function addPeerReferences(rows: PeerRow[]) {
  const contributors = rows.filter(row => row.perSecond !== null && row.perSecond > 0);
  for (const row of rows) {
    if (!row.benchmark) row.benchmark = benchmark(row, contributors.filter(peer => peer !== row), true);
  }
}

export function comparePerformance(
  rows: PeerRow[],
  role: Role,
  durationMs: number,
  coverage: Pick<RaidPerformanceCoverage, 'recordedRolePlayers' | 'rolePlayers'>,
) {
  if (durationMs < performanceRules.minimumWindowMs) return;
  const minimumAliveMs = durationMs * performanceRules.minimumAliveRatio;
  const maximumAliveDifference = durationMs * performanceRules.maximumAliveRatioDifference;
  const contributors = rows.filter(row => row.player.role === role && row.perSecond !== null);
  const recorded = contributors.filter(row => row.aliveMs >= minimumAliveMs);
  const sufficientCoverage = coverage.recordedRolePlayers >= coverage.rolePlayers * performanceRules.minimumRoleCoverage;
  for (const row of recorded) {
    const peers = recorded.filter(peer => peer !== row && Math.abs(peer.aliveMs - row.aliveMs) <= maximumAliveDifference);
    row.benchmark = benchmark(row, peers, false);
    if (!row.benchmark) continue;
    row.eligibleForReview = sufficientCoverage;
    row.needsReview = row.eligibleForReview && row.benchmark.differencePct <= -performanceRules.reviewGapPct;
  }
  if (sufficientCoverage) reviewContribution(contributors, durationMs);
}

function contributions<T extends Damage | Healing>(
  roster: readonly PlayerRef[],
  durationMs: number,
  deaths: Map<number, PerformanceDeath[]>,
  role: Role,
  report: T | null,
  metric: (row: T['players'][number]) => Contribution,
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
      aliveMs: life.aliveMs,
      benchmark: null,
      eligibleForReview: false,
      needsReview: false,
    });
  }
  if (comparePlayers) comparePerformance(rows, role, durationMs, coverage);
  rows.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || a.player.actorId - b.player.actorId);
  return { rows, coverage };
}

export function vehicleContribution(damage: Damage | null, durationMs: number) {
  const raidVehicleDamage = damage?.durationMs === durationMs ? damage.raidVehicleDamage ?? 0 : 0;
  const playerDamage = damage?.players.reduce((sum, row) => sum + row.total, 0) ?? 0;
  return { raidVehicleDamage, vehicleDominant: raidVehicleDamage > playerDamage };
}

export function analyzeRaidPerformance({ players, deaths, durationMs, damage, healing }: RaidPerformanceInput): RaidPerformance {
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

  const { raidVehicleDamage, vehicleDominant } = vehicleContribution(damage, durationMs);
  const damageResult = contributions(roster, durationMs, deathsByPlayer, 'damage', damage, row => ({
    amount: row.total,
    healing: null,
    absorbs: null,
    overhealPct: null,
  }), !vehicleDominant);
  const healingResult = contributions(roster, durationMs, deathsByPlayer, 'healer', healing, row => {
    const attempted = row.healing + row.overheal;
    return {
      amount: row.healing + row.absorbs,
      healing: row.healing,
      absorbs: row.absorbs,
      overhealPct: attempted > 0 ? row.overheal / attempted * 100 : null,
    };
  });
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

export function reviewFirst(a?: PeerRow, b?: PeerRow) {
  return Number(!!b?.needsReview) - Number(!!a?.needsReview)
    || (a?.needsReview ? (a.benchmark?.differencePct ?? 0) - (b?.benchmark?.differencePct ?? 0) : 0);
}

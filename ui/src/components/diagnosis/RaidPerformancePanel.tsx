import { type CSSProperties, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { DamageReport, QuickOverview, ReportFilter, Scope, TargetDetail } from '../../api/types';
import { formatAmount, formatEventTimeTenths, formatInteger, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { useApp } from '../../store';
import { gameClassColor, roleTitle } from '../overview/players';
import { heartPath } from '../reports/rolePaths';
import { PlayerName } from '../reports/PlayerName';
import { analyzeRaidPerformance, performanceRules, reviewFirst, type RaidPerformance, type RaidPerformanceRow } from './performance';

const VISIBLE_ROWS = 8;
const ALL_FRIENDLY: Scope = { perspective: 'friendly', source: [], target: [], ability: [] };
type Metric = 'damage' | 'healing';
type Split = { boss: number; other: number };

function damageSplit(report: DamageReport, target: TargetDetail): Map<number, Split> | null {
  if (!target.enemies.some(enemy => enemy.isBoss)) return null;
  const bosses = new Set(target.enemies.filter(enemy => enemy.isBoss || enemy.sharesBossHp).map(enemy => enemy.name));
  const rows = new Map<number, Split>();
  for (const player of report.players) {
    if (!player.targets.length) continue;
    const split: Split = { boss: 0, other: 0 };
    for (const hit of player.targets) {
      if (hit.target.kind === 'unit' && bosses.has(hit.target.name)) split.boss += hit.amount;
      else split.other += hit.amount;
    }
    rows.set(player.player, split);
  }
  return rows;
}

export interface RaidPerformanceSummary {
  damage: number;
  healing: number;
  end: number;
  comparable: boolean;
}

export function RaidPerformancePanel({ logId, fightIndex, overview, waveStart, onReview }: {
  logId: string;
  fightIndex: number;
  overview: QuickOverview;
  waveStart: number | null;
  onReview?: (summary: RaidPerformanceSummary | null) => void;
}) {
  const [metric, setMetric] = useState<Metric>('damage');
  const [showAll, setShowAll] = useState(false);
  const [full, setFull] = useState(false);
  const [retry, setRetry] = useState(0);
  const [roster, setRoster] = useState('role');
  const [order, setOrder] = useState('review');
  const setTab = useApp(s => s.setTab);
  const setRange = useApp(s => s.setRange);
  const duration = overview.timeline.durationMs;
  const beforeWave = waveStart !== null && waveStart >= performanceRules.minimumWindowMs;
  const end = beforeWave && !full ? waveStart : duration;
  const [loaded, setLoaded] = useState<{ end: number; data: RaidPerformance } | null>(null);
  const [loadedSplit, setLoadedSplit] = useState<{ end: number; rows: Map<number, Split> | null } | null>(null);
  const performance = loaded?.end === end ? loaded.data : null;
  const split = metric === 'damage' && loadedSplit?.end === end ? loadedSplit.rows : undefined;
  useEffect(() => {
    onReview?.(performance ? {
      damage: performance.damage.filter(row => row.needsReview).length,
      healing: performance.healing.filter(row => row.needsReview).length,
      comparable: [...performance.damage, ...performance.healing].some(row => row.eligibleForReview),
      end,
    } : null);
  }, [end, onReview, performance]);

  useEffect(() => {
    let stale = false;
    const filter: ReportFilter = {
      startMs: null,
      endMs: end === duration ? null : end,
      attribution: 'reattributed',
      includeOverkill: false,
      deathCutoff: null,
    };
    const damageReport = api.damageDoneReport(logId, fightIndex, filter);
    void Promise.allSettled([damageReport, api.healingReport(logId, fightIndex, filter)])
      .then(([damage, healing]) => {
        if (stale) return;
        setLoaded({ end, data: analyzeRaidPerformance({
          players: overview.players,
          deaths: overview.deaths,
          durationMs: end,
          damage: damage.status === 'fulfilled' ? damage.value : null,
          healing: healing.status === 'fulfilled' ? healing.value : null,
        }) });
      });
    void Promise.resolve(damageReport).then(async report => {
      if (stale || report?.durationMs !== end) return;
      const target = await api.targetDetail(logId, fightIndex, '', filter, ALL_FRIENDLY);
      if (!stale) setLoadedSplit({ end, rows: damageSplit(report, target) });
    }).catch(() => {
      if (!stale) setLoadedSplit({ end, rows: null });
    });
    return () => { stale = true; };
  }, [logId, fightIndex, duration, end, overview, retry]);

  const rows = performance?.[metric] ?? [];
  const coverage = performance?.coverage[metric];
  const reviewFor = (kind: Metric) => performance?.[kind].filter(row => row.needsReview).length ?? 0;
  const primaryOnly = roster === 'role' && coverage?.rolePlayers !== 0;
  const primaryRole = metric === 'damage' ? 'damage' : 'healer';
  const leaderboard = primaryOnly ? rows.filter(row => row.player.role === primaryRole) : rows;
  const ranked = leaderboard.map((row, i) => ({ row, rank: row.amount === null ? null : i + 1 }));
  const sorted = order === 'review' ? [...ranked].sort(({ row: a }, { row: b }) => reviewFirst(a, b)) : ranked;
  const visible = showAll ? sorted : sorted.slice(0, VISIBLE_ROWS);
  const maximumRate = leaderboard[0]?.perSecond ?? 0;
  const raidTotal = rows.reduce((total, row) => total + (row.amount ?? 0), 0);
  const hasComparison = rows.some(row => row.eligibleForReview);
  const openMetric = async () => {
    const { view, filters, setPerspective, clearFilters } = useApp.getState();
    const onDiagnosis = () => useApp.getState().view === view && useApp.getState().tab === 'diagnosis';
    if (filters.perspective !== 'friendly') await setPerspective('friendly');
    if (!onDiagnosis()) return;
    if (filters.own.length || filters.other.length || filters.ability.length) await clearFilters();
    if (!onDiagnosis()) return;
    await setRange(end < duration ? { startMs: 0, endMs: end } : null);
    if (onDiagnosis()) await setTab(metric, 'tab');
  };

  return <section className="panel panel-pad diagnosis-performance" aria-labelledby="diagnosis-performance-title">
    <div className="diagnosis-section-header">
      <div>
        <h3 id="diagnosis-performance-title" className="h2">{t('diagnosis.performance')}</h3>
        <p className="muted">{t('diagnosis.performanceWindow', { time: formatEventTimeTenths(end) })}</p>
      </div>
      {beforeWave && <div className="diagnosis-switch" role="group" aria-label={t('diagnosis.windows')}>
        <button type="button" aria-pressed={!full} onClick={() => { setFull(false); setShowAll(false); }}>{t('diagnosis.preWave')}</button>
        <button type="button" aria-pressed={full} onClick={() => { setFull(true); setShowAll(false); }}>{t('range.whole')}</button>
      </div>}
    </div>
    <div className="diagnosis-performance-nav">
      <div className="diagnosis-switch" role="group" aria-label={t('diagnosis.metrics')}>
        {(['damage', 'healing'] as const).map(kind => <button type="button" key={kind} aria-pressed={metric === kind}
          onClick={() => { setMetric(kind); setShowAll(false); }}>
          {t(kind === 'damage' ? 'tabs.damageDone' : 'tabs.healing')}
          {reviewFor(kind) > 0 && <span className="diagnosis-count">{t('diagnosis.reviewCount', { count: reviewFor(kind) })}</span>}
        </button>)}
      </div>
      <button type="button" className="btn" onClick={() => void openMetric()}>{t(metric === 'healing' ? 'diagnosis.openHealing' : 'diagnosis.openDamage')}</button>
    </div>
    {coverage?.status === 'ready' ? <>
      <p className="diagnosis-coverage muted">{t('diagnosis.coverage', { seen: coverage.recordedRolePlayers, total: coverage.rolePlayers })}
        {performance && performance.coverage.unclassifiedPlayers > 0 && <> · {t('diagnosis.unknownRoles', { count: performance.coverage.unclassifiedPlayers })}</>}
        {!hasComparison && <> · {t('diagnosis.noPeers')}</>}
      </p>
      {metric === 'damage' && performance && performance.raidVehicleDamage > 0 &&
        <p className="diagnosis-coverage muted">{t('report.raidVehicleDamage', { amount: formatAmount(performance.raidVehicleDamage) })}</p>}
      {rows.length > 0 && <div className="diagnosis-ranking-controls">
        <label><span>{t('diagnosis.rankingPlayers')}</span>
          <select value={primaryOnly ? 'role' : 'all'} onChange={event => { setRoster(event.currentTarget.value); setShowAll(false); }}>
            <option value="role" disabled={coverage?.rolePlayers === 0}>{t('diagnosis.rankingRole')}</option>
            <option value="all">{t('diagnosis.rankingAll')}</option>
          </select>
        </label>
        <label><span>{t('diagnosis.rankingOrder')}</span>
          <select value={order} onChange={event => { setOrder(event.currentTarget.value); setShowAll(false); }}>
            <option value="review">{t('diagnosis.rankingReviewFirst')}</option>
            <option value="rate">{t('diagnosis.rankingRate')}</option>
          </select>
        </label>
      </div>}
      {leaderboard.length > 0 && <p className="muted diagnosis-scroll-hint">{t('diagnosis.scrollMetrics')}</p>}
      {leaderboard.length ? <div className="diagnosis-table-scroll" tabIndex={0} role="region" aria-label={t('diagnosis.performance')}>
        <table className="diagnosis-table">
          <thead><tr>
            <th scope="col">{t('diagnosis.member')}</th>
            <th scope="col">{t(metric === 'healing' ? 'diagnosis.effectiveHealing' : 'diagnosis.damageTotal')}</th>
            <th scope="col">{metric === 'healing' ? 'HPS' : 'DPS'}</th>
            {split && <>
              <th scope="col">{t('diagnosis.bossDamage')}</th>
              <th scope="col">{t('diagnosis.otherDamage')}</th>
            </>}
            <th scope="col">{t('diagnosis.survival')}</th>
            {metric === 'healing' && <th scope="col">{t('diagnosis.overheal')}</th>}
            <th scope="col">{t('diagnosis.peerMedian')}</th>
          </tr></thead>
          <tbody>{visible.map(({ row, rank }) => <PerformanceRow key={row.player.actorId} row={row} rank={rank}
            metric={metric} end={end} raidTotal={raidTotal} maximumRate={maximumRate}
            split={split ? split.get(row.player.actorId) ?? null : undefined} />)}</tbody>
        </table>
      </div> : <p className="muted">{t('diagnosis.noContributions')}</p>}
      {leaderboard.length > VISIBLE_ROWS && <button type="button" className="btn diagnosis-show-all" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        {showAll ? t('diagnosis.showLess') : t('diagnosis.showAll', { count: leaderboard.length })}
      </button>}
      {split === null && <p className="diagnosis-coverage muted">{t('diagnosis.targetSplitUnavailable')}</p>}
      <details className="diagnosis-method"><summary>{t('diagnosis.method')}</summary>
        <p>{t(metric === 'healing' ? 'diagnosis.healingMethod' : 'diagnosis.damageMethod')}</p>
        {split && <p>{t('diagnosis.targetSplitMethod')}</p>}
        <p>{t('diagnosis.peerRules', { gap: performanceRules.reviewGapPct, alive: performanceRules.minimumAliveRatio * 100, delta: performanceRules.maximumAliveRatioDifference * 100, coverage: performanceRules.minimumRoleCoverage * 100, peers: performanceRules.minimumPeers, time: performanceRules.minimumWindowMs / 1000 })}</p>
      </details>
    </> : coverage ? <p role="status" className="muted">{t('diagnosis.performanceUnavailable')}{' '}
      <button type="button" className="btn" onClick={() => { setLoaded(null); setLoadedSplit(null); setRetry(retry + 1); }}>{t('diagnosis.retry')}</button>
    </p> : <p className="muted diagnosis-loading" role="status">{t('diagnosis.loadingPerformance')}</p>}
  </section>;
}

function PerformanceRow({ row, rank, metric, end, raidTotal, maximumRate, split }: {
  row: RaidPerformanceRow;
  rank: number | null;
  metric: Metric;
  end: number;
  raidTotal: number;
  maximumRate: number;
  split?: Split | null;
}) {
  const { player } = row;
  const amount = (v: number | null) => v === null ? '—' : formatAmount(v);
  return <tr className={row.needsReview ? 'diagnosis-review-row' : undefined}>
    <th scope="row">
      <div className="diagnosis-ranked-player">
        <span className="diagnosis-rank num">{rank === null ? '—' : formatInteger(rank)}</span>
        <div className="diagnosis-player-identity">
          <PlayerName player={player} size={18} showRole />
          <span className="diagnosis-row-secondary">{localizeSpecName(player.specName) ?? roleTitle(player.role)}</span>
        </div>
      </div>
    </th>
    <td>
      <span className="num">{amount(row.amount)}</span>
      {metric === 'healing' && row.absorbs !== null && row.absorbs > 0 && <span className="diagnosis-row-secondary">{t('diagnosis.absorbs', { amount: amount(row.absorbs) })}</span>}
    </td>
    <td className="num">
      {amount(row.perSecond)}
      {row.amount !== null && row.perSecond !== null && raidTotal > 0 && maximumRate > 0 && <>
        <span className="diagnosis-rate-track" aria-hidden="true"><span className="diagnosis-rate-fill"
          style={{ width: `${100 * row.perSecond / maximumRate}%`, background: gameClassColor(player.classToken, 'var(--muted)') }} /></span>
        <span className="diagnosis-row-secondary diagnosis-share">{t('diagnosis.raidShare', { value: formatPercent(100 * row.amount / raidTotal) })}</span>
      </>}
    </td>
    {split !== undefined && <>
      <td className="num">{amount(split?.boss ?? null)}</td>
      <td className="num">{amount(split?.other ?? null)}</td>
    </>}
    <td><span className="num">{formatPercent(100 * row.aliveMs / end)}</span>
      {row.deathCount > 0 && <span className="diagnosis-row-secondary">{t('diagnosis.deathFrequency', { count: row.deathCount })}</span>}
    </td>
    {metric === 'healing' && <td className="num">{row.overhealPct === null ? '—' : formatPercent(row.overhealPct)}</td>}
    <td><PerformanceBenchmark row={row} /></td>
  </tr>;
}

export function benchmarkGroup(benchmark: NonNullable<RaidPerformanceRow['benchmark']>) {
  const label = benchmark.kind === 'team' ? 'diagnosis.teamReference'
    : benchmark.kind === 'spec' ? (benchmark.referenceOnly ? 'diagnosis.specReference' : 'diagnosis.specPeers')
    : benchmark.referenceOnly ? 'diagnosis.roleReference' : 'diagnosis.rolePeers';
  return t(label, { count: benchmark.peers });
}

export function PerformanceBenchmark({ row, showAlive }: { showAlive?: boolean; row?: Pick<RaidPerformanceRow, 'benchmark' | 'needsReview'> }) {
  const benchmark = row?.benchmark;
  const contribution = benchmark?.contribution;
  const other = contribution?.other;
  const hint = contribution ? [
    t('diagnosis.contributionReview', { gap: performanceRules.reviewGapPct }),
    other && [t(other.kind === 'role' ? 'diagnosis.rolePeers' : 'diagnosis.specPeers', { count: other.peers }),
      formatAmount(other.perSecond), formatPercent(other.differencePct)].join(' · '),
  ].filter(Boolean).join('\n') : undefined;
  return benchmark ? <>
      <span className="num">{formatAmount(benchmark.perSecond)}</span>{' '}
      <span className={row?.needsReview ? 'diagnosis-gap diagnosis-review-label num' : 'diagnosis-gap num'}
        data-direction={benchmark.differencePct < 0 ? 'below' : 'above'}
        style={{ '--diagnosis-gap-intensity': `${Math.min(100, Math.abs(benchmark.differencePct) * 2)}%` } as CSSProperties}>
        {benchmark.differencePct > 0 ? '+' : ''}{formatPercent(benchmark.differencePct)}
      </span>
      <span className="diagnosis-row-secondary" title={benchmark.referenceOnly ? t('diagnosis.referenceHint') : hint}>
        {benchmarkGroup(benchmark)}
        {showAlive && contribution && <span className="review-alive" aria-label={t('raid.rankings.alive', { value: formatPercent(Math.round(contribution.alivePct)) })}>
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d={heartPath} /></svg>
          {formatPercent(Math.round(contribution.alivePct))}
        </span>}
      </span>
    </> : <span className="muted">—</span>;
}

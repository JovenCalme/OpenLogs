import type { GroupedRow, PlayerRef } from '../../api/types';
import { APP_VERSION } from '../../build';
import { formatAmount, formatInteger, formatPercent, formatScaled, formatShare } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { classTokenFor, localPlayerIcons } from '../../icons';
import { benchmarkGroup } from '../diagnosis/RaidPerformancePanel';
import { reviewFirst, type PeerRow } from '../diagnosis/performance';
import { rowLabel, rowValue, valueLabel } from '../filters/labels';
import { metricColumns } from '../reports/metricColumns';
import { raidMetricHeadings } from '../reports/RaidMetricTable';
import { rosterIndex } from '../reports/reportData';
import type { RaidSummaryPng } from './exportPng';
import type { RaidReports } from './raidReports';

export const rankingTabs = [
  ['damage', 'tabs.damageDone'], ['healing', 'tabs.healing'], ['taken', 'tabs.damageTaken'],
  ['deaths', 'tabs.deaths'], ['interrupts', 'kicks.interrupts'], ['dispels', 'kicks.dispels'],
] as const;
export type RankingMetric = typeof rankingTabs[number][0];

export function orderedRanking(data: RaidReports, metric: RankingMetric, order: string) {
  const direction = order === 'asc' ? 1 : -1;
  if (metric === 'deaths') {
    const rows = [...data.deaths.byPlayer].sort((a, b) => direction * (a.deaths - b.deaths));
    return { kind: 'deaths', metric, rows, report: { ...data.deaths, byPlayer: rows } } as const;
  }
  if (metric === 'interrupts' || metric === 'dispels') {
    const key = metric === 'interrupts' ? 'interruptRows' : 'dispelRows';
    const rows = [...data.kicks[key]].sort((a, b) => direction * (a.count - b.count));
    return { kind: 'kicks', metric, rows, report: { ...data.kicks, [key]: rows } } as const;
  }
  const breakdown = data[metric];
  const performance = metric === 'taken' ? undefined : data.performance[metric];
  const member = (row: GroupedRow) => row.key.kind === 'unit' && row.key.unit.kind === 'player'
    ? performance?.get(row.key.unit.actorId) : undefined;
  const ranks = new Map(breakdown.rows.map((row, i) => [row, i + 1]));
  const rows = [...breakdown.rows].sort((a, b) => order === 'review'
    ? reviewFirst(member(a), member(b)) : direction * (a.amount - b.amount));
  const vehicle = metric === 'damage' && data.raidVehicleDamage > 0 ? [
    t('report.raidVehicleDamage', { amount: formatAmount(data.raidVehicleDamage) }),
    data.vehicleDominant && t('raid.rankings.vehicleDominant'),
  ].filter(Boolean).join(' · ') : '';
  return { kind: 'metric', metric, rows, report: { ...breakdown, rows }, performance, ranks, member, vehicle } as const;
}

export type RaidRanking = ReturnType<typeof orderedRanking>;

function peerDetail(member: PeerRow | undefined, isPlayer: boolean) {
  const peer = member?.benchmark;
  if (!peer) return t(isPlayer ? 'diagnosis.noPeers' : 'diagnosis.nonPlayer');
  const gap = (peer.differencePct > 0 ? '+' : '') + formatPercent(peer.differencePct);
  return [
    `${t('diagnosis.peerMedian')} ${formatAmount(peer.perSecond)} ${gap}`,
    benchmarkGroup(peer),
    peer.contribution && t('raid.rankings.alive', { value: formatPercent(Math.round(peer.contribution.alivePct)) }),
  ].filter(Boolean).join(' · ');
}

function leaderboard(ranking: RaidRanking, metric: string): NonNullable<RaidSummaryPng['leaderboard']> {
  const roster = rosterIndex(ranking.report.roster);
  const styles = getComputedStyle(document.documentElement);
  function identity(player: PlayerRef | undefined) {
    if (!player) return {};
    const token = player.classToken ?? (player.classId == null ? null : classTokenFor(player.classId));
    const key = token?.toLowerCase();
    const color = key && styles.getPropertyValue(`--wow-class-${key}`).trim();
    return {
      role: player.role,
      spec: localizeSpecName(player.specName),
      iconUrls: localPlayerIcons(player.specIcon, token),
      color,
      nameColor: key && (styles.getPropertyValue(`--dark-class-${key}`).trim() || color),
    };
  }
  const header = { player: t('report.player'), metric };
  if (ranking.kind === 'deaths') {
    const top = Math.max(1, ...ranking.rows.map(row => row.deaths));
    return { ...header, rows: ranking.rows.map((row, i) => {
      const player = roster.get(row.player);
      return {
        ...identity(player), name: player?.name ?? t('report.unknownPlayer'), rank: i + 1,
        fraction: row.deaths / top, value: formatInteger(row.deaths),
        detail: `${t('setDeaths.column.pulls')} ${formatInteger(row.pulls)}`,
      };
    }) };
  }
  if (ranking.kind === 'kicks') {
    const top = Math.max(1, ...ranking.rows.map(row => row.count));
    return { ...header, rows: ranking.rows.map((row, i) => {
      const unit = rowValue(row.key);
      return {
        ...identity(unit.kind === 'player' ? roster.get(unit.actorId) : undefined),
        name: valueLabel(unit, row.name, row.number, 'own', row.spellId), rank: i + 1,
        fraction: row.count / top, value: formatInteger(row.count),
      };
    }) };
  }
  const columns = metricColumns(ranking.metric).filter(column => !column.hasValue || ranking.rows.some(column.hasValue));
  const top = Math.max(0, ...ranking.rows.map(row => row.amount));
  return {
    ...header, unit: t(raidMetricHeadings[ranking.metric][1]), share: t('report.share'),
    rows: ranking.rows.map((row, i) => {
      const unit = rowValue(row.key);
      const member = ranking.member(row);
      const details = columns.map(column => `${column.label} ${column.format(row) ?? '—'}`);
      if (ranking.performance?.size) details.push(peerDetail(member, unit.kind === 'player'));
      return {
        ...identity(unit.kind === 'player' ? roster.get(unit.actorId) : undefined),
        rank: ranking.ranks.get(row) ?? i + 1, name: rowLabel(row),
        value: formatScaled(row.amount), fraction: top > 0 ? row.amount / top : 0,
        rate: formatScaled(row.perSecond), share: formatShare(row.share * 100),
        detail: details.join(' · '), review: member?.needsReview,
      };
    }),
  };
}

export function rankingSnapshot(ranking: RaidRanking, options: {
  name?: string; fileName: string; scope: string; order: string; bosses: string[];
}): RaidSummaryPng {
  const metric = t(rankingTabs.find(([tab]) => tab === ranking.metric)![1]);
  const total = ranking.kind === 'metric' ? ranking.report.total
    : ranking.kind === 'deaths' ? ranking.rows.reduce((n, row) => n + row.deaths, 0)
    : ranking.rows.reduce((n, row) => n + row.count, 0);
  const summary = [`${t('raid.rankings.total')} ${formatInteger(total)}`, ranking.kind === 'metric' && ranking.vehicle];
  return {
    title: [options.name, t('raid.rankings.title'), metric].filter(Boolean).join(' · '),
    subtitle: `${options.scope} · ${options.order}\n${summary.filter(Boolean).join(' · ')}`,
    fileName: [options.fileName.replace(/\.[^.]+$/, ''), options.name, ranking.metric, 'rankings.png'].filter(Boolean).join('-'),
    edition: t('app.edition') + ' ' + APP_VERSION,
    leaderboard: leaderboard(ranking, metric),
    footer: options.bosses.join(' · '),
    conclusion: [], kpis: [], sections: [],
  };
}

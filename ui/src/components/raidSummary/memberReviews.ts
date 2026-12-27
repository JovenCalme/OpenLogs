import type { PlayerRef } from '../../api/types';
import { formatAmount, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { reviewFirst } from '../diagnosis/performance';
import type { RaidSummaryPngRow } from './exportPng';
import type { RaidReports } from './raidReports';

export interface MemberReview {
  player: PlayerRef;
  role: 'damage' | 'healer';
  rate: string;
  median: string;
  fraction: number;
  gap: string;
  alive: string;
}

export function memberReviews(performance: RaidReports['performance'], scope: string): RaidSummaryPngRow[] {
  const members = (['damage', 'healing'] as const).flatMap(metric => {
    const unit = t(metric === 'damage' ? 'report.dps' : 'report.hps');
    return [...performance[metric].values()].filter(row => row.needsReview).sort(reviewFirst).flatMap<MemberReview>(row => {
      const peer = row.benchmark;
      if (!peer || row.perSecond === null) return [];
      const group = t(peer.kind === 'spec' ? 'raidSummary.spec' : 'raidSummary.role');
      return [{
        player: row.player, role: metric === 'damage' ? 'damage' : 'healer',
        rate: `${formatAmount(row.perSecond)} ${unit}`, median: `${group} ${formatAmount(peer.perSecond)}`,
        fraction: row.perSecond / peer.perSecond, gap: formatPercent(peer.differencePct),
        alive: formatPercent(Math.round(100 * row.aliveMs / row.attendedMs)),
      }];
    });
  });
  return members.length ? [{ title: scope, members }] : [];
}

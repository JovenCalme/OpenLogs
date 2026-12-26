import type { Breakdown, HealingReport, PlayerHealing } from '../../api/types';
import { t } from '../../i18n/i18n';
import { useApp } from '../../store';
import type { AugSplit } from './augSplit';
import { useAugExtras } from './augExtras';
import { BreakdownPanel } from './BreakdownPanel';
import { metricColumns } from './metricColumns';

const healingSplit = (p: PlayerHealing): AugSplit => ({
  own: p.healing + p.absorbs,
  supportReceived: p.supportReceived,
  supportGiven: p.supportGiven,
  supportSelf: p.supportSelf,
  supportReceivedFrom: p.supportReceivedFrom,
  supportReceivedByBuff: p.supportReceivedByBuff,
  supportCreditedByBuff: p.supportCreditedByBuff,
});

/**
 * Healing through the breakdown panel with overheal; hits only for a single source, the Aug extras of today's report
 * in the unfiltered source view.
 */
export function HealingTab({ report, breakdown }: { report: HealingReport; breakdown: Breakdown }) {
  const aug = useAugExtras(report, breakdown, 'healing', healingSplit);
  const singleSource = useApp((s) => s.scope.source.length === 1);
  const columns = [...metricColumns('healing', singleSource), ...aug.deltaColumns];
  return <BreakdownPanel tab="healing" breakdown={breakdown} title={t('tabs.healing')} unit={t('report.hps')} extraColumns={columns} {...aug.panel} />;
}

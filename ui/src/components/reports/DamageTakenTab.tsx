import type { Breakdown } from '../../api/types';
import { t } from '../../i18n/i18n';
import { BreakdownPanel } from './BreakdownPanel';
import { metricColumns } from './metricColumns';

export function DamageTakenTab({ breakdown }: { breakdown: Breakdown }) {
  return <BreakdownPanel tab="taken" breakdown={breakdown} title={t('tabs.damageTaken')} unit={t('report.dtps')} hint={t('report.takenHint')} extraColumns={metricColumns('taken')} />;
}

import type { Breakdown, DamageReport, PlayerDamage } from '../../api/types';
import { formatAmount } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { useApp } from '../../store';
import { useAugExtras } from './augExtras';
import { BreakdownPanel } from './BreakdownPanel';
import { castsColumn, hitColumns } from './hitColumns';

const damageSplit = (p: PlayerDamage) => p;

/**
 * Damage Done through the breakdown panel; the Aug extras of today's report show in the unfiltered source view,
 * hits and misses only for a single source.
 */
export function DamageDoneTab({ report, breakdown }: { report: DamageReport; breakdown: Breakdown }) {
  const aug = useAugExtras(report, breakdown, 'damage', damageSplit);
  const scope = useApp((s) => s.scope);
  const singleSource = scope.source.length === 1;
  const vehicleDamage = scope.perspective === 'friendly' && !scope.source.length && !scope.target.length && !scope.ability.length
    ? report.raidVehicleDamage ?? 0 : 0;
  return (
    <BreakdownPanel
      tab="damage"
      breakdown={breakdown}
      title={t('tabs.damageDone')}
      unit={t('report.dps')}
      extraColumns={[...(singleSource ? hitColumns(true) : [castsColumn()]), ...aug.deltaColumns]}
      {...aug.panel}
      hint={vehicleDamage > 0 ? t('report.raidVehicleDamage', { amount: formatAmount(vehicleDamage) }) : undefined}
    />
  );
}

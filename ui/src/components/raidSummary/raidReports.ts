import { api } from '../../api/client';
import type { Breakdown, DamageReport, ReportFilter, Scope, SetCommand, SetDeaths, SetInterrupts } from '../../api/types';
import { SIDES } from '../../scopeSides';
import { vehicleContribution } from '../diagnosis/performance';
import { raidPeers } from './raidPeers';

const scope: Scope = { perspective: 'friendly', source: [], target: [], ability: [] };

// The reports share one set pass, so player IDs and the analysed time window agree.
export async function raidReports(logId: string, fights: number[], includeOverkill: boolean, isStale: () => boolean) {
  const filter: ReportFilter = { startMs: null, endMs: null, deathCutoff: null, attribution: 'reattributed', includeOverkill };
  const commands: SetCommand[] = (['damage', 'healing', 'taken'] as const).map(tab => ({
    command: 'breakdown_report', args: { filter, scope, metric: SIDES[tab].metric, group: SIDES[tab].own, includePlayerAmountsByPull: tab !== 'taken' },
  }));
  commands.push(
    { command: 'deaths_report', args: { filter, scope } },
    { command: 'interrupts_report', args: { filter, scope, group: 'source' } },
    { command: 'damage_done_report', args: { filter } },
  );
  const [damage, healing, taken, deaths, kicks, output] = await api.pullSet(logId, fights, commands, { isStale }) as
    [Breakdown, Breakdown, Breakdown, SetDeaths, SetInterrupts, DamageReport];
  if (deaths.pulls.length !== fights.length || kicks.pulls.length !== fights.length) throw new Error('Incomplete pull set');
  const vehicle = vehicleContribution(output, damage.durationMs);
  return {
    damage, healing, taken, deaths, kicks, ...vehicle,
    performance: {
      damage: raidPeers(deaths, damage, 'damage', !vehicle.vehicleDominant),
      healing: raidPeers(deaths, healing, 'healer', true),
    },
  };
}

export type RaidReports = Awaited<ReturnType<typeof raidReports>>;

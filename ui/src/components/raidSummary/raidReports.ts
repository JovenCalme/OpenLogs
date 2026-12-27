import { api } from '../../api/client';
import type { Breakdown, DamageReport, RaidLogOverview, ReportFilter, Scope, SetCommand, SetDeaths, SetInterrupts } from '../../api/types';
import { SIDES } from '../../scopeSides';
import { vehicleContribution } from '../diagnosis/performance';
import { raidPeers } from './raidPeers';

const scope: Scope = { perspective: 'friendly', source: [], target: [], ability: [] };

function reportCommands(includeOverkill: boolean) {
  const filter: ReportFilter = { startMs: null, endMs: null, deathCutoff: null, attribution: 'reattributed', includeOverkill };
  const breakdown = (tab: 'damage' | 'healing' | 'taken'): SetCommand => ({
    command: 'breakdown_report', args: { filter, scope, metric: SIDES[tab].metric, group: SIDES[tab].own, includePlayerAmountsByPull: tab !== 'taken' },
  });
  return {
    damage: breakdown('damage'), healing: breakdown('healing'), taken: breakdown('taken'),
    deaths: { command: 'deaths_report', args: { filter, scope } },
    kicks: { command: 'interrupts_report', args: { filter, scope, group: 'source' } },
    output: { command: 'damage_done_report', args: { filter } },
  } satisfies Record<string, SetCommand>;
}

function performanceReports(fights: number[], damage: Breakdown, healing: Breakdown, deaths: SetDeaths, output: DamageReport) {
  if (deaths.pulls.length !== fights.length || deaths.pulls.some((pull, i) => pull.fightIndex !== fights[i])) {
    throw new Error('Incomplete pull set');
  }
  const vehicle = vehicleContribution(output, damage.durationMs);
  return {
    ...vehicle,
    performance: {
      damage: raidPeers(deaths, damage, 'damage', !vehicle.vehicleDominant),
      healing: raidPeers(deaths, healing, 'healer', true),
    },
  };
}

// The reports share one set pass, so player IDs and the analysed time window agree.
export async function raidReports(logId: string, fights: number[], includeOverkill: boolean, isStale: () => boolean) {
  const c = reportCommands(includeOverkill);
  const [damage, healing, taken, deaths, kicks, output] = await api.pullSet(logId, fights,
    [c.damage, c.healing, c.taken, c.deaths, c.kicks, c.output], { isStale }) as
    [Breakdown, Breakdown, Breakdown, SetDeaths, SetInterrupts, DamageReport];
  if (kicks.pulls.length !== fights.length) throw new Error('Incomplete pull set');
  return { damage, healing, taken, deaths, kicks, ...performanceReports(fights, damage, healing, deaths, output) };
}

export async function bossSummaryReports(logId: string, fights: number[], isStale?: () => boolean) {
  const c = reportCommands(false);
  const [report, damage, healing, deaths, output] = await api.pullSet(logId, fights,
    [{ command: 'raid_overview', args: {} }, c.damage, c.healing, c.deaths, c.output], { isStale }) as
    [RaidLogOverview, Breakdown, Breakdown, SetDeaths, DamageReport];
  return { report, ...performanceReports(fights, damage, healing, deaths, output) };
}

export type RaidReports = Awaited<ReturnType<typeof raidReports>>;

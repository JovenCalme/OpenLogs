import { api } from '../../api/client';
import type { Breakdown, DamageReport, HealingReport, ReportFilter, Scope, SetCommand, SetDeaths, SetInterrupts } from '../../api/types';
import { SIDES } from '../../scopeSides';
import { analyzeRaidPerformance } from '../diagnosis/performance';

const scope: Scope = { perspective: 'friendly', source: [], target: [], ability: [] };

// The reports share one set pass, so player IDs and the analysed time window agree.
export async function raidReports(logId: string, fights: number[], includeOverkill: boolean, isStale: () => boolean) {
  const filter: ReportFilter = { startMs: null, endMs: null, deathCutoff: null, attribution: 'reattributed', includeOverkill };
  const commands: SetCommand[] = (['damage', 'healing', 'taken'] as const).map(tab => ({
    command: 'breakdown_report', args: { filter, scope, metric: SIDES[tab].metric, group: SIDES[tab].own },
  }));
  commands.push(
    { command: 'deaths_report', args: { filter, scope } },
    { command: 'interrupts_report', args: { filter, scope, group: 'source' } },
    { command: 'damage_done_report', args: { filter } },
    { command: 'healing_report', args: { filter } },
  );
  const [damage, healing, taken, deaths, kicks, output, heals] = await api.pullSet(logId, fights, commands, { isStale }) as
    [Breakdown, Breakdown, Breakdown, SetDeaths, SetInterrupts, DamageReport, HealingReport];
  if (deaths.pulls.length !== fights.length || kicks.pulls.length !== fights.length) throw new Error('Incomplete pull set');
  const performance = killPerformance(deaths, output, heals);
  const index = (rows: typeof performance.damage) => new Map(rows.map(row => [row.player.actorId, row]));
  return {
    damage, healing, taken, deaths, kicks,
    raidVehicleDamage: performance.raidVehicleDamage, vehicleDominant: performance.vehicleDominant,
    performance: { damage: index(performance.damage), healing: index(performance.healing) },
  };
}

export function killPerformance(report: SetDeaths, damage: DamageReport, healing: HealingReport) {
  const absentMs = new Map<number, number>();
  let durationMs = 0;
  const deaths = report.pulls.flatMap(pull => {
    const start = durationMs;
    durationMs += pull.durationMs;
    const present = new Set(pull.lifetime.map(life => life.player));
    for (const { actorId } of report.roster) {
      if (!present.has(actorId)) absentMs.set(actorId, (absentMs.get(actorId) ?? 0) + pull.durationMs);
    }
    // A death without a resurrection only lasts until this pull ends.
    return pull.deaths.map(death => ({
      player: death.player, t: start + death.t, resurrectedAt: null,
      deadUntil: start + Math.min(pull.durationMs, death.deadUntil ?? death.resurrectedAt ?? pull.durationMs),
    }));
  });
  return analyzeRaidPerformance({ players: report.roster, deaths, absentMs, durationMs, damage, healing });
}

export type RaidReports = Awaited<ReturnType<typeof raidReports>>;

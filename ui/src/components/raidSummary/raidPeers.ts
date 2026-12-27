import type { Breakdown, PlayerRef, Role, SetDeaths } from '../../api/types';
import { addPeerReferences, comparePerformance, type PeerRow, survival } from '../diagnosis/performance';

/** Compare everyone who was present for all of the subject's fights, using only those fights. */
export function raidPeers(report: SetDeaths, table: Breakdown, role: Role, allowReview: boolean) {
  const amounts = table.playerAmountsByPull;
  const result = new Map<number, PeerRow & { attendedMs: number }>();
  if (!amounts || report.pulls.some(pull => !amounts[pull.fightIndex])) throw new Error('Incomplete per-pull amounts');
  if (!table.durationMs) return result;

  const roster = new Map<number, PlayerRef>();
  for (const player of [...table.roster, ...report.roster]) {
    if (player.role || !roster.has(player.actorId)) roster.set(player.actorId, player);
  }
  const pulls = report.pulls.map(pull => {
    const values = amounts[pull.fightIndex];
    const present = new Set(pull.lifetime.map(life => life.player));
    for (const id of Object.keys(values)) present.add(Number(id));
    const alive = new Map<number, number>();
    for (const id of present) {
      const deaths = pull.deaths.filter(death => death.player === id);
      alive.set(id, survival(deaths, pull.durationMs).aliveMs);
    }
    return { ...pull, values, alive };
  });
  const groups = new Map<string, { fights: typeof pulls; subjects: Set<number> }>();
  for (const id of roster.keys()) {
    const fights = pulls.filter(pull => pull.alive.has(id));
    if (!fights.length) continue;
    const key = fights.map(pull => pull.fightIndex).join(',');
    const group = groups.get(key);
    if (group) group.subjects.add(id);
    else groups.set(key, { fights, subjects: new Set([id]) });
  }

  for (const { fights, subjects } of groups.values()) {
    const durationMs = fights.reduce((sum, pull) => sum + pull.durationMs, 0);
    const rows: PeerRow[] = [];
    let rolePlayers = 0;
    for (const [id, player] of roster) {
      if (!fights.every(pull => pull.alive.has(id))) continue;
      if (player.role === role) rolePlayers++;
      if (!fights.some(pull => pull.values[id] !== undefined)) continue;
      const amount = fights.reduce((sum, pull) => sum + (pull.values[id] ?? 0), 0);
      const aliveMs = fights.reduce((sum, pull) => sum + (pull.alive.get(id) ?? 0), 0);
      // The visible DPS/HPS column uses the selected kills' full duration, even for substitutes.
      rows.push({ player, perSecond: amount * 1000 / table.durationMs, aliveMs,
        benchmark: null, eligibleForReview: false, needsReview: false });
    }
    if (allowReview) comparePerformance(rows, role, durationMs, {
      rolePlayers, recordedRolePlayers: rows.filter(row => row.player.role === role).length,
    });
    addPeerReferences(rows);
    for (const row of rows) {
      if (subjects.has(row.player.actorId)) result.set(row.player.actorId, { ...row, attendedMs: durationMs });
    }
  }
  return result;
}

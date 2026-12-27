import { describe, expect, it } from 'vitest';
import type { PlayerRef } from '../../api/types';
import { damageReportFixture, healingReportFixture } from '../../test/reportFixtures';
import { analyzeRaidPerformance } from './performance';

const durationMs = 100_000;

function player(actorId: number, specId: number | null = 62, role: PlayerRef['role'] = 'damage'): PlayerRef {
  return {
    actorId, specId, role, name: `Player ${actorId}`,
    specName: null, specIcon: null, classId: null, classToken: null,
  };
}

function damage(...amounts: number[]) {
  return {
    durationMs,
    roster: [],
    players: amounts.map((total, index) => ({
      ...damageReportFixture.players[0], player: index + 1, own: total * 2, total,
    })),
  };
}

function healing(...rows: [healing: number, absorbs: number, overheal: number][]) {
  return {
    durationMs,
    roster: [],
    players: rows.map(([healing, absorbs, overheal], index) => ({
      ...healingReportFixture.players[0], player: index + 1, healing, absorbs, overheal,
    })),
  };
}

describe('raid performance', () => {
  it('compares Classic players without a spec ID by role, including peers with a known spec', () => {
    const rows = analyzeRaidPerformance({
      players: [player(1, 0), player(2, 0), player(3, 0), player(4, 64)],
      deaths: [], durationMs, damage: damage(4_000, 9_000, 11_000, 10_000), healing: null,
    }).damage;
    expect(rows.find(row => row.player.actorId === 1)).toMatchObject({
      benchmark: { kind: 'role', peers: 3, perSecond: 100 }, needsReview: true,
    });
  });

  it('prefers same-spec DPS and flags a large role gap when same-spec peers are scarce', () => {
    const rows = analyzeRaidPerformance({
      players: [player(1), player(2), player(3), player(4, 64)],
      deaths: [], durationMs, damage: damage(7_500, 9_000, 11_000, 1_000), healing: null,
    }).damage;
    expect(rows.find(row => row.player.actorId === 1)).toMatchObject({
      amount: 7_500, perSecond: 75, aliveMs: durationMs,
      benchmark: { kind: 'spec', peers: 2, perSecond: 100, differencePct: -25 },
      eligibleForReview: true, needsReview: true,
    });
    expect(rows.find(row => row.player.actorId === 4)).toMatchObject({
      benchmark: { kind: 'role', peers: 3, perSecond: 90 },
      eligibleForReview: true, needsReview: true,
    });
  });

  it('includes absorbs in effective HPS and leaves shields out of overheal', () => {
    const result = analyzeRaidPerformance({
      players: [player(1, 65, 'healer'), player(2, 257, 'healer'), player(3, 105, 'healer'), player(4)],
      deaths: [], durationMs, damage: null,
      healing: healing([3_000, 2_000, 3_000], [9_000, 1_000, 500], [0, 10_000, 0], [1_000, 0, 0]),
    });
    expect(result.healing.find(row => row.player.actorId === 1)).toMatchObject({
      amount: 5_000, perSecond: 50, healing: 3_000, absorbs: 2_000, overhealPct: 50,
      benchmark: { kind: 'role', peers: 2, perSecond: 100, differencePct: -50 }, needsReview: true,
    });
    expect(result.healing.find(row => row.player.actorId === 3)?.overhealPct).toBeNull();
    expect(result.healing.find(row => row.player.actorId === 4)?.benchmark).toBeNull();
    expect(result.coverage.healing).toEqual({ status: 'ready', rolePlayers: 3, recordedRolePlayers: 3 });
  });

  it('preserves direct player amounts without ranking shortfalls when raid vehicles dominate', () => {
    const result = analyzeRaidPerformance({
      players: [player(1), player(2), player(3)], deaths: [], durationMs,
      damage: { ...damage(1_000, 10_000, 10_000), raidVehicleDamage: 100_000 }, healing: null,
    });
    expect(result.raidVehicleDamage).toBe(100_000);
    expect(result.vehicleDominant).toBe(true);
    expect(result.damage.find(row => row.player.actorId === 1)).toMatchObject({
      amount: 1_000, benchmark: null, eligibleForReview: false, needsReview: false,
    });
  });

  it('merges overlapping downtime and reviews low contributions even with non-comparable survival', () => {
    const rows = analyzeRaidPerformance({
      players: [player(1), player(2), player(3), player(4)], durationMs,
      damage: damage(3_000, 9_000, 11_000, 10_000), healing: null,
      deaths: [
        { player: 1, t: 10_000, deadUntil: 20_000, resurrectedAt: null },
        { player: 1, t: 12_000, resurrectedAt: 24_000 },
        { player: 2, t: 40_000, resurrectedAt: null },
        { player: 3, t: durationMs, resurrectedAt: null },
      ],
    }).damage;
    expect(rows.find(row => row.player.actorId === 1)).toMatchObject({
      aliveMs: 86_000, deathCount: 2, needsReview: true, benchmark: { contribution: { alivePct: 86 } },
    });
    expect(rows.find(row => row.player.actorId === 2)).toMatchObject({ aliveMs: 40_000, deathCount: 1, benchmark: null });
    expect(rows.find(row => row.player.actorId === 3)).toMatchObject({ aliveMs: durationMs, deathCount: 0 });
  });

  it('reviews low effective healing against the role even when the same spec is typical', () => {
    const result = analyzeRaidPerformance({
      players: [65, 65, 65, 257, 257, 257].map((spec, i) => player(i + 1, spec, 'healer')),
      durationMs, deaths: [{ player: 1, t: 30_000, resurrectedAt: null }], damage: null,
      healing: healing([300, 200, 4000], [500, 0, 0], [500, 0, 0], [1000, 0, 0], [1000, 0, 0], [1000, 0, 0]),
    });
    expect(result.healing.find(row => row.player.actorId === 1)).toMatchObject({
      needsReview: true, benchmark: { kind: 'role', differencePct: -50, contribution: { alivePct: 30 } },
    });
  });

  it('preserves missing rows, suppresses claims in poorly covered reports, and includes roster metadata from valid reports', () => {
    const result = analyzeRaidPerformance({
      players: [player(1), player(2), player(3), player(4), player(5)], deaths: [], durationMs,
      damage: { ...damage(1_000, 10_000, 10_000), roster: [player(6, null, null)] }, healing: null,
    });
    expect(result.coverage).toEqual({
      damage: { status: 'ready', rolePlayers: 5, recordedRolePlayers: 3 },
      healing: { status: 'unavailable', rolePlayers: 0, recordedRolePlayers: 0 },
      unclassifiedPlayers: 1,
    });
    expect(result.damage.find(row => row.player.actorId === 1)).toMatchObject({
      benchmark: { differencePct: -90 }, eligibleForReview: false, needsReview: false,
    });
    expect(result.damage.find(row => row.player.actorId === 4)).toMatchObject({ amount: null, perSecond: null, benchmark: null });
  });

  it('rejects a mismatched window and skips comparison during short pulls', () => {
    const players = [player(1), player(2), player(3)];
    const result = analyzeRaidPerformance({
      players, deaths: [], durationMs: 15_000, damage: { ...damage(1_000, 9_000, 9_000), durationMs: 15_000 },
      healing: healing([1_000, 0, 0]),
    });
    expect(result.coverage.healing.status).toBe('window_mismatch');
    expect(result.healing).toEqual([]);
    expect(result.damage[0].perSecond).toBe(600);
    expect(result.damage.every(row => row.benchmark === null && !row.needsReview)).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { Role } from '../../api/types';
import { breakdownFixture, damageReportFixture, deathsReportFixture, interruptsReportFixture } from '../../test/reportFixtures';
import { raidReports } from './raidReports';

vi.mock('../../api/client', () => ({ api: { pullSet: vi.fn() } }));

type Amounts = Record<number, Record<number, number>>;

async function rankings(roles: (Role | null)[], amounts: Amounts, dead?: number, specs: number[] = []) {
  const roster = roles.map((role, i) => ({ ...breakdownFixture.roster[0], actorId: i + 1, specId: specs[i] ?? null, role }));
  const fights = Object.keys(amounts).map(Number);
  const pulls = fights.map(fightIndex => ({
    fightIndex, durationMs: 50_000,
    lifetime: Object.keys(amounts[fightIndex]).map(Number).map(player => ({ player })),
    deaths: dead ? [{ player: dead, t: 5000, resurrectedAt: null }] : [],
  }));
  const durationMs = fights.length * 50_000;
  const totals = roster.map(({ actorId }) => Object.values(amounts).reduce((sum, pull) => sum + (pull[actorId] ?? 0), 0));
  const table = { ...breakdownFixture, durationMs, roster, playerAmountsByPull: amounts,
    rows: totals.map((amount, i) => ({ ...breakdownFixture.rows[0], amount, perSecond: amount * 1000 / durationMs,
      key: { kind: 'unit', unit: { kind: 'player', actorId: i + 1 } } })) };
  const damage = { ...damageReportFixture, durationMs, roster, players: totals.map((total, i) => ({ player: i + 1, total })) };
  vi.mocked(api.pullSet).mockResolvedValueOnce([table, table, table, { ...deathsReportFixture, roster, pulls },
    { ...interruptsReportFixture, pulls }, damage]);
  return (await raidReports('log', fights, false, () => false)).performance;
}

describe('boss ranking peer medians', () => {
  it.each(['damage', 'healer'] as const)('keeps two disjoint groups separate for %s and excludes the player', async role => {
    const ranks = await rankings(Array(6).fill(role), {
      4: { 1: 500, 2: 1000, 3: 1500 }, 17: { 4: 8000, 5: 10000, 6: 20000 },
    });
    const rows = role === 'damage' ? ranks.damage : ranks.healing;
    expect(rows.get(1)?.benchmark).toMatchObject({ peers: 2, perSecond: 12.5, differencePct: -60 });
    expect(rows.get(4)?.benchmark).toMatchObject({ peers: 2, perSecond: 150, differencePct: expect.closeTo(-46.6667) });
  });

  it('uses only matching pulls for substitutes even when teammates played additional fights', async () => {
    const { damage } = await rankings(['damage', 'damage', 'damage', 'damage'], {
      1: { 1: 500, 2: 1000, 3: 1500 }, 8: { 2: 30000, 3: 40000, 4: 10000 },
    });
    expect(damage.get(1)?.benchmark).toMatchObject({ peers: 2, perSecond: 12.5, differencePct: -60 });
    expect(damage.get(4)?.benchmark).toMatchObject({ peers: 2, perSecond: 350 });
  });

  it('reviews low damage after early death but keeps off-role activity and small groups reference-only', async () => {
    const ranks = await rankings(['damage', 'damage', 'damage', 'tank', 'tank', null],
      { 7: { 1: 100, 2: 1000, 3: 1500, 4: 300, 5: 900, 6: 150 } }, 1);
    expect(ranks.damage.get(1)).toMatchObject({ benchmark: { kind: 'role', perSecond: 25 }, needsReview: true });
    expect(ranks.damage.get(4)).toMatchObject({ benchmark: { peers: 1, perSecond: 18 }, needsReview: false });
    expect(ranks.healing.get(1)).toMatchObject({ benchmark: { perSecond: 25 }, needsReview: false });
    expect(ranks.healing.get(6)).toMatchObject({ benchmark: { kind: 'team', peers: 5 }, needsReview: false });
  });

  it('reviews a role shortfall even when the same-spec median is met', async () => {
    const { damage } = await rankings(Array(6).fill('damage'),
      { 7: { 1: 500, 2: 500, 3: 500, 4: 1000, 5: 1000, 6: 1000 } }, undefined, [1, 1, 1, 2, 2, 2]);
    expect(damage.get(1)).toMatchObject({ needsReview: true, benchmark: {
      kind: 'role', peers: 5, differencePct: -50, contribution: { other: { kind: 'spec', differencePct: 0 } },
    } });
  });

  it('uses the 25% threshold for full-fight damage and does not flag death alone', async () => {
    const amounts = { 7: { 1: 750, 2: 1000, 3: 1000 } };
    const { damage } = await rankings(Array(3).fill('damage'), amounts, 1);
    expect(damage.get(1)).toMatchObject({ needsReview: true, benchmark: { contribution: { alivePct: 10 } } });
    const above = await rankings(Array(3).fill('damage'), { 7: { ...amounts[7], 1: 751 } }, 1);
    expect(above.damage.get(1)?.needsReview).toBe(false);
  });

  it('retains a spec shortfall when role output is typical and checks early healer deaths too', async () => {
    const { damage } = await rankings(Array(6).fill('damage'),
      { 7: { 1: 500, 2: 1000, 3: 1000, 4: 500, 5: 500, 6: 500 } }, 1, [1, 1, 1, 2, 2, 2]);
    expect(damage.get(1)).toMatchObject({ needsReview: true, benchmark: { kind: 'spec', peers: 2, differencePct: -50 } });
    const { healing } = await rankings(Array(3).fill('healer'), { 7: { 1: 100, 2: 1000, 3: 1000 } }, 1);
    expect(healing.get(1)).toMatchObject({ needsReview: true, benchmark: { contribution: { alivePct: 10 } } });
  });

  it('does not divide by zero when all recorded healing is overheal', async () => {
    const ranks = await rankings(['healer', 'healer', 'healer'], { 7: { 1: 0, 2: 0, 3: 0 } });
    for (const member of ranks.healing.values()) {
      expect(member).toMatchObject({ benchmark: null, needsReview: false });
    }
  });

  it('does not invent a comparison when the only other player joined a separate kill', async () => {
    const ranks = await rankings(['damage', 'damage'], { 8: { 1: 1000 }, 11: { 2: 2000 } });
    expect(ranks.damage.get(1)?.benchmark).toBeNull();
    expect(ranks.healing.get(2)?.benchmark).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { layoutFor, picksFor } from '../../test/foreverTalentFixture';
import type { PlayerRef, SetupRow, TalentPick } from '../../api/types';
import foreverBuilds from './foreverBuilds.json';
import { compareTalents } from './talentComparison';

function playerFor(role: PlayerRef['role']): PlayerRef {
  return { actorId: 1, name: 'Kara', classId: null, classToken: null, role, specId: null, specName: null, specIcon: null };
}

function rowFor(classId: number, talents: TalentPick[]): SetupRow {
  return {
    actorId: 1,
    itemLevel: null,
    className: null,
    setup: { kind: 'logged', game: 'forever', layoutKey: classId, talents, snapshot: { kind: 'pullStart' }, gear: [], stats: [] },
  };
}

describe('compareTalents', () => {
  it('matches all 326 bundled plans against the exported talent layouts', () => {
    expect(foreverBuilds.builds.reduce((total, build) => total + build.plans.length, 0)).toBe(326);
    for (const build of foreverBuilds.builds) {
      const layout = layoutFor(build.classId);
      const role = build.role === 'tank' ? 'tank' : 'damage';
      const player = playerFor(role);
      const allPicks = build.plans.map((plan) => picksFor(layout, plan));
      for (const [index, picks] of allPicks.entries()) {
        const row = rowFor(build.classId, picks);
        const result = compareTalents(player, row, layout, build.size);
        expect(result, JSON.stringify({ classId: build.classId, treeId: build.treeId, role, size: build.size, index })).toMatchObject({ closest: index });
        expect(result?.plans[index]).toMatchObject({ points: 0, changes: [], expected: result?.actual });
        expect(result?.plans.map((plan) => plan.picks)).toEqual(allPicks);
        expect(result?.plans.map((plan) => plan.popularity)).toEqual(build.plans.map((plan) => plan.popularity));
      }
    }
  });

  it('shows the 20-player feral damage primary plan and its three alternatives', () => {
    const build = foreverBuilds.builds.find((entry) => entry.size === 20 && entry.classId === 11 && entry.role === 'damage')!;
    const layout = layoutFor(build.classId);
    const row = rowFor(build.classId, picksFor(layout, build.plans[0]));
    const result = compareTalents(playerFor('damage'), row, layout, 20);
    expect(result?.closest).toBe(0);
    expect(result?.plans.map(({ popularity, expected }) => ({ popularity, expected }))).toEqual([
      { popularity: '50.6%', expected: [8, 33, 10] },
      { popularity: '31.0%', expected: [9, 33, 9] },
      { popularity: '10.6%', expected: [8, 33, 10] },
      { popularity: '1.6%', expected: [9, 33, 9] },
    ]);
  });
  it('selects an exact alternative and favors the primary plan on a tie', () => {
    const build = foreverBuilds.builds.find((entry) => entry.classId === 8 && entry.plans.length > 1)!;
    const layout = layoutFor(build.classId);
    const [primary, alternate] = build.plans;
    const player = playerFor('damage');
    const picks = picksFor(layout, alternate);
    const result = compareTalents(player, rowFor(build.classId, picks), layout, build.size);
    expect(result?.closest).toBe(1);
    expect(result?.plans[1]).toMatchObject({ points: 0, changes: [] });
    expect(result?.plans[0].points).toBeGreaterThan(0);

    const primaryRanks: Record<string, number | undefined> = primary.ranks;
    const shared = picks
      .map((pick) => ({ ...pick, rank: Math.min(pick.rank, primaryRanks[pick.node] ?? 0) }))
      .filter((pick) => pick.rank > 0);
    const tied = compareTalents(player, rowFor(build.classId, shared), layout, build.size);
    expect(tied?.plans[0].points).toBe(tied?.plans[1].points);
    expect(tied?.closest).toBe(0);
  });

  it('shows the two changed ranks for a single point moved within the main tree', () => {
    const build = foreverBuilds.builds.find((entry) => entry.classId === 8)!;
    const layout = layoutFor(build.classId);
    const tree = layout.trees.find((entry) => entry.id === build.treeId)!;
    const picks = picksFor(layout, build.plans[0]);
    const from = tree.nodes.find((node) => picks.some((pick) => pick.node === node.id && pick.rank > 1))!;
    const to = tree.nodes.find((node) => !picks.some((pick) => pick.node === node.id))!;
    const original = picks.find((pick) => pick.node === from.id)!;
    original.rank -= 1;
    picks.push({ node: to.id, entry: to.entries[0].id, rank: 1 });
    const result = compareTalents(playerFor('damage'), rowFor(build.classId, picks), layout, build.size);
    expect(result?.actual).toEqual(result?.plans[0].expected);
    expect(result?.plans[0]).toMatchObject({ points: 1, changes: expect.arrayContaining([
      { name: from.entries[0].name, actual: original.rank, expected: original.rank + 1 },
      { name: to.entries[0].name, actual: 1, expected: 0 },
    ]) });
  });

  it('counts unspent points and skips incomplete identification', () => {
    const build = foreverBuilds.builds.find((entry) => entry.classId === 8)!;
    const layout = layoutFor(build.classId);
    const picks = picksFor(layout, build.plans[0]);
    const removed = picks.pop()!;
    const player = playerFor('damage');
    const row = rowFor(build.classId, picks);
    expect(compareTalents(player, row, layout, build.size)?.plans[0].points).toBe(removed.rank);
    expect(compareTalents(player, undefined, layout)).toBeNull();
    expect(compareTalents(player, row, undefined)).toBeNull();
    expect(compareTalents(player, rowFor(build.classId, []), layout)).toBeNull();
    expect(compareTalents(player, rowFor(build.classId, [...picks, { ...removed, entry: -1 }]), layout)).toBeNull();
    expect(compareTalents(player, rowFor(build.classId, [...picks, { ...removed, rank: 100 }]), layout)).toBeNull();
    expect(compareTalents(player, rowFor(build.classId, [...picks, picks[0]]), layout)).toBeNull();

    const tied = layout.trees.slice(0, 2).map((tree) => tree.nodes[0]).map((node) => ({ node: node.id, entry: node.entries[0].id, rank: 1 }));
    expect(compareTalents(player, rowFor(build.classId, tied), layout)).toBeNull();
  });

  it('matches the feral build to the role established in the fight', () => {
    const tank = foreverBuilds.builds.find((entry) => entry.classId === 11 && entry.role === 'tank')!;
    const layout = layoutFor(11);
    const row = rowFor(11, picksFor(layout, tank.plans[0]));
    expect(compareTalents(playerFor('tank'), row, layout, tank.size)?.plans[0].points).toBe(0);
    expect(compareTalents(playerFor('damage'), row, layout, tank.size)?.plans[0].points).toBeGreaterThan(0);
    expect(compareTalents(playerFor(null), row, layout, tank.size)).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { FightRow, PlayerRef, SetupState } from '../../api/types';
import type { TalentLayout } from '../../gameData';
import { compareRetail, retailScope } from './retailTalents';

vi.mock('./retailBuilds.json', () => ({ default: {
  date: '2026-12-21',
  builds: [{
    code: 'CEkAAAAAAAAAAAAAAAAAAAAAAA',
    hero: 'FEL-SCARRED',
    popularity: '50.0%',
    url: 'https://www.archon.gg/wow/builds/havoc/demon-hunter/mythic-plus/overview/10/all-dungeons/this-week',
    picks: [[141812, 4, 1270898]],
  }],
} }));

const layout: TalentLayout = {
  trees: [{
    id: 1, name: 'Havoc', edges: [],
    nodes: [{
      id: 110427, row: 10.25, col: 3, kind: 'tiered',
      entries: [[137049, 1], [137048, 2], [137047, 1]].map(([id, maxRank]) =>
        ({ id, maxRank, name: 'Eternal Hunt', icon: null })),
    }],
  }],
  hero: [],
};
const havoc: PlayerRef = {
  actorId: 1, name: 'Test', specId: 577, specName: 'Havoc Demon Hunter', specIcon: null,
  classId: 12, classToken: 'DEMONHUNTER', role: 'damage',
};
const encounter: FightRow = {
  index: 1, encounterId: 3470, name: 'Raid boss', difficulty: 16, difficultyLabel: null, outcome: 'kill',
  durationMs: 0, bossHpPercent: null, playerCount: 20, startUnixMs: 0, zone: null,
  run: null, runIndex: null, combat: null,
};

function key(level: number): FightRow {
  return {
    ...encounter, index: 2, encounterId: 0, difficulty: 8, run: {
      instanceId: 1, killedBosses: 0, running: false, provisional: false,
      key: { keystoneLevel: level, challengeModeId: 1, affixIds: [], totalTimeMs: null, bosses: null, timer: null },
    },
  };
}

describe('retail talent references', () => {
  it('uses the containing key rather than treating its boss as a raid encounter', () => {
    const pull = { ...encounter, difficulty: 8, runIndex: 2 };
    expect(retailScope(pull, [key(24)])).toEqual({ kind: 'mythicPlus', level: 24, bracket: 'standard' });
    expect(retailScope(pull, [key(25)])).toEqual({ kind: 'mythicPlus', level: 25, bracket: 'high' });
    expect(retailScope(key(10), [])).toEqual({ kind: 'mythicPlus', level: 10, bracket: 'standard' });
    expect(retailScope(pull, [key(6)])).toBeUndefined();
    expect(retailScope(pull, [])).toBeUndefined();
  });

  it('selects the raid difficulty from the logged difficulty ID', () => {
    expect(retailScope({ ...encounter, difficulty: 14 }, [])).toEqual({ kind: 'raid', difficulty: 'normal' });
    expect(retailScope({ ...encounter, difficulty: 15 }, [])).toEqual({ kind: 'raid', difficulty: 'heroic' });
    expect(retailScope(encounter, [])).toEqual({ kind: 'raid', difficulty: 'mythic' });
    expect(retailScope({ ...encounter, difficulty: 23 }, [])).toBeUndefined();
    expect(retailScope({ ...encounter, difficulty: 17 }, [])).toBeUndefined();
  });

  it('maps the recommended Havoc build and compares its Apex ranks with a logged allocation', () => {
    const scope = { kind: 'mythicPlus', level: 10, bracket: 'standard' } as const;
    const reference = compareRetail(havoc, undefined, layout, scope)!;
    expect(reference.url).toContain('/havoc/demon-hunter/mythic-plus/overview/10/');
    const apex = reference.picks.filter(pick => pick.node === 110427);
    expect(apex.map(pick => pick.rank)).toEqual([1, 2, 1]);
    const setup: SetupState = { kind: 'logged', game: 'retail', layoutKey: 577, snapshot: { kind: 'keyStart' },
      stats: [], gear: [], talents: reference.picks };
    expect(compareRetail(havoc, setup, layout, scope)?.points).toBe(0);
    const oneRankLess = { ...setup, talents: setup.talents.filter(pick => pick.entry !== apex[2].entry) };
    expect(compareRetail(havoc, oneRankLess, layout, scope)?.points).toBe(1);
    expect(compareRetail(havoc, setup, undefined, scope)?.changes).toBeNull();
  });
});

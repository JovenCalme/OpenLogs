import { describe, expect, it } from 'vitest';
import type { RaidBuffEvidence } from '../../api/types';
import { foreverBuffAlternatives, foreverBuffRules } from './foreverBuffRules';
import { retailBuffRules } from './retailBuffRules';
import { analyzeBuffs } from './raidBuffCoverage';

function sample(): RaidBuffEvidence {
  return {
    durationMs: 1000,
    players: [
      { actor: 1, name: 'Tank', role: 'tank', classId: 1, alive: [[0,400],[800,1000]], damage: [{ school: 1, amount: 5 }] },
      { actor: 2, name: 'Lock', role: 'damage', classId: 9, alive: [[0,1000]], damage: [{ school: 36, amount: 90 }, { school: 5, amount: 5 }] },
    ],
    bosses: [{ actor: 3, name: 'Boss', active: [[100,900]], damageTaken: 100 }],
    auras: [], casts: [],
  };
}
const aura = (spellId: number, target: number, startMs: number, endMs: number, source = 2) =>
  ({ spellId, target, startMs, endMs, source });
const forever = (...pulls: RaidBuffEvidence[]) => analyzeBuffs(pulls, foreverBuffRules, foreverBuffAlternatives).rows;

describe('raid buff evidence', () => {
  it('clips overlapping ranks and sources to living time and weights pulls by time', () => {
    const a = sample(), b = sample();
    a.auras.push({ ...aura(1243,1,-100,300), estimated: true }, aura(21562,1,200,900,1), aura(1243,2,0,1000));
    b.players = b.players.slice(0,1);
    const row = forever(a,b).find(r => r.rule.key === 'fort')!;
    expect(row.covered).toBe(1500);
    expect(row.estimated).toBe(true);
    expect(row.targets[1].estimated).toBe(false);
    expect(row.eligible).toBe(2200);
    expect(row.targets[0]).toEqual({ name: 'Tank', covered: 500, eligible: 1200, estimated: true });
  });
  it('separates hybrid masks and ranks magic vulnerability ahead of physical for spell-heavy raids', () => {
    const result = analyzeBuffs([sample()], retailBuffRules);
    expect(result.damage).toEqual({ physical: 5, spell: 90, other: 5 });
    const boss = result.rows.filter(r => r.rule.scope === 'boss');
    expect(boss[0]).toMatchObject({ rule: { key: 'chaosBrand' }, share: .9, absent: 1, ratio: 0 });
    expect(boss.find(r => r.rule.key === 'mysticTouch')?.share).toBe(.05);
  });
  it('merges alternatives only for advice and tracks actual time at five stacks', () => {
    const p = sample();
    p.auras.push({ ...aura(11597,3,0,650,1), stacks: [{ t: 200, count: 5 }, { t: 500, count: 4 }] }, aura(8647,3,500,1000));
    const row = forever(p).find(r => r.rule.key === 'sunder');
    expect(row).toMatchObject({ covered: 550, eligible: 800, maxed: 300, substitute: 1, priority: 0 });
  });
  it('changes the one-warlock assignment only when physical damage leads and armor coverage is low', () => {
    const p = sample();
    const plan = (...pulls: RaidBuffEvidence[]) => analyzeBuffs(pulls, foreverBuffRules, foreverBuffAlternatives).plans;
    expect(plan(p).curse).toBe('elements');
    p.players[0].damage[0].amount = 900;
    expect(plan(p).curse).toBe('recklessness');
    p.auras.push(aura(770,3,0,1000));
    expect(plan(p).curse).toBe('elements');
    expect(plan(p,p).curse).toBeNull();
  });
  it('does not flag a missing weapon imbue from Windfury casts without continuous auras', () => {
    const p = sample();
    p.casts.push({ source: 1, spellId: 10614 });
    const rows = forever(p);
    expect(rows.find(r => r.rule.key === 'windfury')).toMatchObject({ observed: true, ratio: null, priority: 0 });
    expect(rows.find(r => r.rule.key === 'flametongue')).toMatchObject({ observed: false, ratio: null, priority: 0 });
    p.auras.push(aura(15036, 1, 0, 400));
    expect(forever(p).find(r => r.rule.key === 'flametongue')?.ratio).toBeCloseTo(400 / 600);
    expect(forever(p, sample()).find(r => r.rule.key === 'flametongue')?.ratio).toBeNull();
  });
  it('does not infer uptime from a totem cast or an unavailable boss', () => {
    const p = sample();
    p.bosses = [];
    p.casts.push({ source: 1, spellId: 8075 });
    const rows = forever(p);
    for (const key of ['strength','manaSpring','elements']) expect(rows.find(r => r.rule.key === key)?.ratio).toBeNull();
  });
  it('suggests a party candidate only from the same pull and preserves unknown classes', () => {
    const p = sample();
    p.auras.push(aura(6307,2,0,1000));
    expect(forever(p).find(r => r.rule.key === 'bloodpact')?.partyPair).toEqual(['Tank','Lock']);
    p.players[1].classId = null;
    expect(forever(p).find(r => r.rule.key === 'bloodpact')?.partyPair).toBeUndefined();
    expect(forever(p).find(r => r.rule.key === 'fort')?.absent).toBe(0);
  });
});

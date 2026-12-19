import { describe, expect, it } from 'vitest';
import { foreverBuffAlternatives, foreverBuffRules } from './foreverBuffRules';

const rules = new Map(foreverBuffRules.map(rule => [rule.key, rule]));

describe('Forever team-buff rule data', () => {
  it('keeps the logged effect separate from the rank, summon and proc spell IDs', () => {
    expect(rules.get('strength')).toMatchObject({
      scope: 'raid',
      ids: [8076, 8162, 8163, 10441, 25362],
      castIds: [8075, 8160, 8161, 10442, 25361],
    });
    expect(rules.get('windfury')?.ids).not.toContain(8516);
    expect(rules.get('manaSpring')).toMatchObject({ scope: 'party', castOnly: true });
    expect(rules.get('manaTide')).toMatchObject({ scope: 'party', castOnly: true, optional: true });
    expect(rules.get('judgementWisdom')?.ids).not.toContain(20353);
    expect(rules.get('moonkin')?.ids).not.toContain(24858);
  });

  it('preserves armor sources, stack counts, magic schools and optional effects', () => {
    expect(foreverBuffAlternatives).toContainEqual(['sunder', 'expose']);
    expect(rules.get('sunder')).toMatchObject({ ids: [7386, 7405, 8380, 11596, 11597], maxStacks: 5 });
    expect(rules.get('expose')?.maxStacks).toBeUndefined();
    expect(rules.get('elements')).toMatchObject({ ids: [1311676, 1311677, 1311680], schools: [126] });
    expect(rules.get('judgementCrusader')).toMatchObject({ schools: [2], optional: true });
    expect(rules.get('vampiricEmbrace')).toMatchObject({ scope: 'boss', optional: true });
  });

  it('uses unique keys and resolves every alternative', () => {
    expect(rules.size).toBe(foreverBuffRules.length);
    const auraIds = foreverBuffRules.flatMap(rule => rule.ids);
    expect(new Set(auraIds).size).toBe(auraIds.length);
    for (const [first, ...others] of foreverBuffAlternatives) {
      expect(rules.has(first)).toBe(true);
      for (const key of others) expect(rules.get(key)?.scope).toBe(rules.get(first)?.scope);
    }
    for (const rule of foreverBuffRules) {
      expect(rule.ids.length).toBeGreaterThan(0);
      expect(rule.castIds?.every(id => !rule.ids.includes(id)) ?? true).toBe(true);
      expect(rule.faction).toBeUndefined();
    }
  });
});

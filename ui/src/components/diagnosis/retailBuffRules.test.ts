import { describe, expect, it } from 'vitest';
import { retailBuffRules } from './retailBuffRules';

describe('retail raid buff rules', () => {
  it('uses the hostile auras for damage amplifiers rather than the permanent provider passives', () => {
    expect(retailBuffRules.find(rule => rule.key === 'mysticTouch')).toMatchObject({ scope: 'boss', benefit: 'physical', providers: [10], ids: [113746] });
    expect(retailBuffRules.find(rule => rule.key === 'chaosBrand')).toMatchObject({ scope: 'boss', benefit: 'spell', providers: [12], ids: [1490] });
    expect(retailBuffRules.find(rule => rule.key === 'huntersMark')).toMatchObject({ scope: 'boss', providers: [3], ids: [257284] });
    expect(retailBuffRules.flatMap(rule => rule.ids)).not.toContain(8647);
    expect(retailBuffRules.flatMap(rule => rule.ids)).not.toContain(255260);
  });

  it('keeps weapon coatings and optional encounter tools out of mandatory coverage', () => {
    const rogue = retailBuffRules.filter(rule => rule.providers.includes(4));
    expect(rogue.map(rule => rule.ids)).toEqual([[392388], [5760]]);
    expect(rogue.every(rule => rule.scope === 'boss' && rule.optional)).toBe(true);
    const optionalKeys = retailBuffRules.filter(rule => rule.optional).map(rule => rule.key);
    expect(optionalKeys).toEqual(expect.arrayContaining(['devotionAura', 'concentrationAura', 'curseOfWeakness', 'curseOfTongues', 'curseOfExhaustion']));
  });

  it('tracks the thirteen Bronze aura variants separately from the cast', () => {
    const bronze = retailBuffRules.find(rule => rule.key === 'blessingOfTheBronze');
    expect(bronze).toMatchObject({ optional: true, scope: 'raid', providers: [13], castIds: [364342] });
    const ids = bronze?.ids ?? [];
    expect(new Set(ids).size).toBe(13);
    expect(ids).toContain(381732);
    expect(ids).toContain(381758);
    expect(ids).not.toContain(364342);
    expect(ids).not.toContain(1271912);
  });
});

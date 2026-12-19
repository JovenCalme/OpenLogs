import { describe, expect, it } from 'vitest';
import { foreverRaidSpell, foreverRaidSpells } from './foreverRaidAssets';
import { foreverRaidCastRange, foreverRaidSpellArea } from './foreverRaidClientSpells';

describe('Forever raid spell references', () => {
  it('includes the damage ID in its parent encounter without leaking it to another boss', () => {
    expect(foreverRaidSpells('barrowDeeps', [3487])).toEqual(expect.arrayContaining([1295651, 1295659]));
    expect(foreverRaidSpells('barrowDeeps', [3486])).not.toContain(1295659);
    expect(foreverRaidSpell(1295659)?.nameEn).toBe('Runic Tempest');
  });

  it('includes verified variants for Bandalar and Khalith', () => {
    expect(foreverRaidSpells('hyjalSummit', [3337])).toEqual(expect.arrayContaining([1250387, 1250396, 1250494]));
    expect(foreverRaidSpells('barrowDeeps', [3489])).toEqual(expect.arrayContaining([1292098, 1308194, 1308207]));
    expect(foreverRaidSpells('barrowDeeps', [3486])).not.toContain(1308194);
    expect(foreverRaidSpell(1250494)?.name).toBe('狂野挥砍');
  });

  it('distinguishes cast distance from the footprint documented for the damage ID', () => {
    expect(foreverRaidCastRange(1295651)?.[3]).toBe(100);
    expect(foreverRaidSpellArea(1295651)).toEqual({ radiusYd: 5 });
    expect(foreverRaidCastRange(1288961)?.[3]).toBe(100);
    expect(foreverRaidSpellArea(1289053)).toEqual({ radiusYd: 40, coneAngleDeg: 45 });
    expect(foreverRaidSpellArea(1302131)).toBeUndefined();
  });

  it('can explain logged spells whose caster is not yet verified without assigning them to a boss', () => {
    expect(foreverRaidSpell(1289053)?.nameEn).toBe('Multi-Shot');
    expect(foreverRaidSpells('hyjalSummit', [3343])).not.toContain(1289053);
    expect(foreverRaidSpells('hyjalSummit')).not.toContain(1289053);
  });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AbilityRow, FilterOption } from './api/types';
import { setCurrentLog } from './currentGame';
import { optionLabel, optionValue } from './components/filters/labels';
import { pickerSections } from './components/filters/pickerModel';
import { abilityBreakdown } from './components/reports/breakdown';
import { locale, setLocale } from './i18n/i18n';
import { loadLocalizedSpellNames, localizedSpellLabel } from './spellLocalization';

const originalLocale = locale;
beforeEach(() => setLocale('zh-CN'));

afterEach(() => {
  setCurrentLog(null);
  setLocale(originalLocale);
  vi.restoreAllMocks();
});

it('uses the active client catalogue without replacing recorded names or mixing other clients', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    if (String(url).endsWith('/retail.json')) return Response.json({ game: 'retail', spells: { 133: '火球术', 24313: '阴影', 42311: '火球术' } });
    return Response.json({ game: 'forever', spells: { 133: '火球术' } });
  });
  await Promise.all([loadLocalizedSpellNames('retail'), loadLocalizedSpellNames('retail')]);
  setCurrentLog({ dataGame: 'retail', game: { kind: 'retail' } });
  expect(localizedSpellLabel(133, 'Fireball')).toBe('火球术');
  expect(localizedSpellLabel(133, '特殊火球术')).toBe('特殊火球术');
  expect(localizedSpellLabel(182422, 'Training Gear')).toBe('训练装备');
  expect(localizedSpellLabel(24313, 'Shade Visual')).toBe('阴影');
  expect(fetch).toHaveBeenCalledTimes(1);
  await loadLocalizedSpellNames('forever');
  setCurrentLog({ dataGame: 'forever', game: { kind: 'forever' } });
  expect(localizedSpellLabel(24313, 'Shade Visual')).toBe('鬼影特效');
  setCurrentLog({ dataGame: 'retail', game: { kind: 'classicEra' } });
  expect(localizedSpellLabel(24313, 'Shade Visual')).toBe('Shade Visual');
});

it('searches the displayed Chinese and logged English without changing the ability identity or merging two spells', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    game: 'retail', spells: { 133: '火球术', 24313: '阴影', 42311: '火球术' },
  }));
  await loadLocalizedSpellNames('retail');
  setCurrentLog({ dataGame: 'retail', game: { kind: 'retail' } });
  const ability = { kind: 'name', name: 'Fireball' } as const;
  const option: FilterOption = { value: { kind: 'ability', ability }, name: 'Fireball',
    primarySpell: 133, variants: [], number: null, npcId: null, instances: [], pets: [] };
  const context = { roster: new Map(), boss: '', playersByRole: false };
  expect(optionLabel(option)).toBe('火球术');
  expect(optionValue(option)).toBe(ability);
  expect(pickerSections([option], context, '火球术')).toHaveLength(1);
  expect(pickerSections([option], context, 'fireball')).toHaveLength(1);
  const row: AbilityRow = { spellId: 133, actorId: 1, actorName: '', kind: 'own', amount: 100,
    support: 0, overheal: 0, hits: 1, crits: 0, maxHit: 100, ticks: 0 };
  const parts = abilityBreakdown([row, { ...row, spellId: 42311 }], { total: 200, roster: new Map(),
    spells: { 133: { name: 'Fireball' }, 42311: { name: 'Another English Name' } } });
  expect(parts).toHaveLength(2);
  expect(parts.map(part => part.amount)).toEqual([100, 100]);
  expect(parts.map(part => part.name)).toEqual(['火球术', '火球术']);
});

it('shows a known English spell name without modifying the original log name', () => {
  const name = '灵魂束缚';
  setCurrentLog({ dataGame: 'forever', game: { kind: 'forever' } });
  expect(localizedSpellLabel(1270498, name)).toBe(name);
  setLocale('zh-TW');
  expect(localizedSpellLabel(1270498, name)).toBe('靈魂束縛');
  setLocale('en-US');
  expect(localizedSpellLabel(1270498, name)).toBe('Soul Tether');
  expect(localizedSpellLabel(1270498, 'Recorded Variant')).toBe('Recorded Variant');
  expect(localizedSpellLabel(5555555, '未知技能')).toBe('未知技能');
});

it('keeps English spell names separate from Chinese while switching the active log', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ game: 'retail', spells: { 133: 'Fireball' } }));
  setLocale('en-US');
  await loadLocalizedSpellNames('retail');
  expect(request).toHaveBeenCalledWith(expect.stringContaining('aura-spells/retail-en-US/names.json'));
  expect(localizedSpellLabel(133, '火球术', 'retail')).toBe('Fireball');
  expect(localizedSpellLabel(133, 'Logged variant', 'retail')).toBe('Logged variant');
  setLocale('zh-TW');
  expect(localizedSpellLabel(133, '火球术', 'retail')).toBe('火球術');
});

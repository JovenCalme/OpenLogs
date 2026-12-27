import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSpellDetails, spellCastRangeLabel, spellDescription } from './auraSpellDescriptions';

afterEach(() => vi.restoreAllMocks());

describe('spell tooltip text', () => {
  it('shows the active aura and the cast description in their respective tooltips', () => {
    const details = { description: '施放时对目标造成伤害。', auraDescription: '每秒失去生命值。', curated: '团本机制摘要。' };
    expect(spellDescription(details, true)).toBe(details.auraDescription);
    expect(spellDescription(details)).toBe(details.description);
    expect(spellDescription({ curated: details.curated }, true)).toBe(details.curated);
    expect(spellDescription({ auraDescription: details.auraDescription })).toBe(details.auraDescription);
  });

  it('fills missing client text with reviewed details for the matching game and spell ID', async () => {
    vi.resetModules();
    const { loadSpellDetails: readDetails } = await import('./auraSpellDescriptions');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => Response.json(String(url).includes('forever-zh-CN/14.json')
      ? { 17742: ['疾病之云'] }
      : {}));
    const details = await readDetails('forever', 'zh-CN', 17742);
    expect(details.name).toBe('疾病之云');
    expect(details.description).toContain('持续20秒');
    expect(spellDescription(details, true)).toBe('身处疾病云中，每秒受到350点自然伤害。');
    expect(spellDescription(await readDetails('forever', 'en-US', 17742), true)).toBeUndefined();
  });

  it('replaces an unverified zero health threshold in the client text for Totemic Restoration', async () => {
    vi.resetModules();
    const { loadSpellDetails: readDetails } = await import('./auraSpellDescriptions');
    const id = 1302496;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => Response.json(String(url).includes(`forever-zh-CN/${id % 64}.json`)
      ? { [id]: ['图腾复苏', '当生命值降至0%时，长者纠爪召唤图腾。'] }
      : {}));
    const details = await readDetails('forever', 'zh-CN', id);
    expect(details.name).toBe('图腾复苏');
    expect(details.description).toContain('恢复满血');
    expect(details.description).not.toContain('0%');
  });
});

describe('spell cast range', () => {
  it('selects a matching difficulty record and keeps the base and aura descriptions distinct', async () => {
    const fixture = new Map<string, object>([
      ['/aura-spells/forever-en-US/5.json', { 69: ['Test Spell', 'Base spell description', 'Aura description'] }],
      ['/aura-spells/forever-ranges/5.json', { 69: [35, 16, 60, 17, 0] }],
      ['/aura-spells/forever-ranges.json', { 35: [0, 0, 0, 35, 0, 35], 60: [0, 0, 8, 30, 0, 40] }],
    ]);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => Response.json(fixture.get(String(url)) ?? {}));
    const base = await loadSpellDetails('forever', 'en-US', 69);
    expect(base.name).toBe('Test Spell');
    expect(base.description).toBe('Base spell description');
    expect(base.auraDescription).toBe('Aura description');
    expect(spellCastRangeLabel(base.castRange)).toBe('Cast range · 35 yd');
    const variant = await loadSpellDetails('forever', 'en-US', 69, 16);
    expect(spellCastRangeLabel(variant.castRange)).toBe('Cast range · Hostile 8 yd–30 yd · Friendly 40 yd');
    expect((await loadSpellDetails('forever', 'en-US', 69, 17)).castRange).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps named unrestricted ranges separate from long finite ranges, and identifies self casts', () => {
    expect(spellCastRangeLabel([0, 0, 0, null, 0, null])).toBe('Cast range · No distance limit');
    expect(spellCastRangeLabel([0, 0, 5, null, 5, null])).toBe('Cast range · 5 yd minimum, no maximum');
    expect(spellCastRangeLabel([0, 0, 0, 2_000, 0, 2_000])).toMatch(/2,?000 yd$/);
    expect(spellCastRangeLabel([1, 0, 0, 0, 0, 0])).toBe('Cast range · Self');
  });

  it('uses a reviewed translation when the Chinese client ships the original English text', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async url => Response.json(String(url).includes('retail-zh-CN/22.json')
      ? { 182422: ['Training Gear', 'Prevents durability loss while sparring against tanking dummies.', 'No durability loss'] }
      : {}));
    expect(await loadSpellDetails('retail', 'zh-CN', 182422)).toMatchObject({
      name: '训练装备',
      description: '与坦克训练假人对练时，装备不会损失耐久度。',
      auraDescription: undefined,
    });
  });

  it('uses the bundled Chinese spell shard for Traditional Chinese with localized text', async () => {
    vi.resetModules();
    const { loadSpellDetails: readDetails } = await import('./auraSpellDescriptions');
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => Response.json(String(url).includes('retail-zh-CN/22.json')
      ? { 182422: ['训练装备', '不会损失耐久度。'] }
      : {}));
    expect(await readDetails('retail', 'zh-TW', 182422)).toMatchObject({
      name: '訓練裝備',
      description: '不會損失耐久度。',
    });
    expect(fetch.mock.calls.some(([url]) => String(url).includes('zh-TW'))).toBe(false);
  });
});

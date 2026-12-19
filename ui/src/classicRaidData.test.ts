import { afterEach, expect, it, vi } from 'vitest';
import { classicBossAsset, classicRaidData, classicSpellText, loadClassicRaidData } from './classicRaidData';

afterEach(() => vi.unstubAllGlobals());

it('keeps same-ID Classic raid assets in their own client and build', async () => {
  const response = (value: object) => new Response(JSON.stringify(value), {
    headers: { 'content-type': 'application/json' },
  });
  const read = vi.fn((input: string) => {
    const titan = input.includes('titan');
    const build = titan ? '3.80.2.71312' : '5.5.4.71317';
    if (input.endsWith('/bosses/catalogue.json')) {
      return Promise.resolve(response({ build, encounters: { 744: [
        { npcId: 33113, name: '首领', mesh: titan ? 'titan-boss' : 'pandaria-boss' },
      ] } }));
    }
    if (input.endsWith('/maps/catalogue.json')) {
      return Promise.resolve(response({ build: 'wrong-build', maps: [{ mesh: 'stale' }] }));
    }
    if (input.endsWith('-spell-tooltips.json')) {
      return Promise.resolve(response({
        build, game: titan ? 'titan' : 'pandaria', locale: 'zhCN',
        spells: { 8: { name: titan ? '泰坦增益' : '熊猫增益', auraDescription: titan ? '提高10%。' : '提高30%。' } },
      }));
    }
    return Promise.resolve(response({ build, encounters: {}, spells: {
      7: { name: titan ? '泰坦技能' : '熊猫技能', description: '持续$d。每$t1秒造成$s1点伤害。', durationMs: 4000 },
    } }));
  });
  vi.stubGlobal('fetch', read);
  await Promise.all([loadClassicRaidData('titan'), loadClassicRaidData('titan'), loadClassicRaidData('pandaria')]);
  expect(read).toHaveBeenCalledTimes(8);
  expect(classicRaidData('titan')?.spells[7].name).toBe('泰坦技能');
  expect(classicRaidData('pandaria')?.spells[7].name).toBe('熊猫技能');
  expect(classicBossAsset('titan', 744, 33113, '首领')?.mesh).toBe('titan-boss');
  expect(classicBossAsset('pandaria', 744, 33113, '首领')?.mesh).toBe('pandaria-boss');
  expect(classicRaidData('pandaria')?.mapAssets).toBeUndefined();
  expect(classicSpellText('titan', 7)).toBe('持续4 秒。每…秒造成…点伤害。');
  expect(classicSpellText('titan', 8, true)).toBe('提高10%。');
  expect(classicSpellText('pandaria', 8, true)).toBe('提高30%。');
});

import { expect, it, vi } from 'vitest';
import { localizeSpecName } from './specNames';

it('preserves the English label in the English interface', () => {
  expect(localizeSpecName('Assassination Rogue')).toBe('Assassination Rogue');
});

it('localizes recognized specializations in the Chinese interface', async () => {
  const previous = document.documentElement.lang;
  document.documentElement.lang = 'zh-CN';
  vi.resetModules();
  try {
    const { localizeSpecName: localize } = await import('./specNames');
    expect(localize('Assassination Rogue')).toBe('奇袭潜行者');
    expect(localize('Combat Rogue')).toBe('战斗潜行者');
    expect(localize('Feral Combat Druid')).toBe('野性战斗德鲁伊');
    expect(localize('Unknown Mage')).toBe('Unknown Mage');
    expect(localize(null)).toBeNull();
    expect(localize(undefined)).toBeUndefined();
  } finally {
    document.documentElement.lang = previous;
    vi.resetModules();
  }
});

import { describe, expect, it, vi } from 'vitest';
import { en } from './en';
import { type Catalog, type MessageKey, t } from './i18n';
import { zhTW } from './zh-TW';
import { zhCN } from './zh-CN';

describe('t', () => {
  it('interpolates parameters and leaves unknown placeholders visible', () => {
    expect(t('start.indexing', { file: 'WoWCombatLog-100726_185823.txt' })).toBe('Reading WoWCombatLog-100726_185823.txt…');
    expect(t('start.indexing')).toBe('Reading {file}…');
  });

  it('chooses the plural form from count', () => {
    expect(t('pulls.count', { count: 1 })).toBe('1 pull');
    expect(t('pulls.count', { count: 3 })).toBe('3 pulls');
  });

  it('groups numeric counts but leaves other numbers raw', () => {
    expect(t('fight.players', { count: 1_234 })).toBe('1,234 players');
    expect(t('overview.unknownSpell', { id: 1300001 })).toBe('Spell 1300001');
  });

  it('retains the placeholders of every Chinese message', () => {
    const placeholders = (message: string) => message.match(/\{\w+\}/g)?.sort() ?? [];
    const entries = (entry: Catalog[MessageKey]) =>
      typeof entry === 'string' ? placeholders(entry) : Object.fromEntries(Object.entries(entry).map(([form, message]) => [form, placeholders(message)]));

    for (const catalog of [zhCN, zhTW]) {
      expect(Object.keys(catalog)).toEqual(Object.keys(en));
      const keys = Object.keys(en) as MessageKey[];
      for (const key of keys) expect(entries(catalog[key]), key).toEqual(entries(en[key]));
    }
  });

  it('uses a saved language on startup and refreshes number formatting and plurals on change', async () => {
    const previous = document.documentElement.lang;
    localStorage.setItem('openlogs.language', 'zh-TW');
    vi.resetModules();
    try {
      const i18n = await import('./i18n');
      const { formatScaled } = await import('./format');
      expect(i18n.locale).toBe('zh-TW');
      expect(i18n.t('game.forever')).toBe('無限服');
      expect(formatScaled(2_260_000)).toBe('226萬');
      i18n.setLocale('zh-CN');
      expect(formatScaled(2_260_000)).toBe('226万');
      i18n.setLocale('en-US');
      expect(formatScaled(2_260_000)).toBe('2.26M');
      expect(i18n.t('pulls.count', { count: 1 })).toBe('1 pull');
      expect(i18n.t('pulls.count', { count: 2 })).toBe('2 pulls');
    } finally {
      localStorage.removeItem('openlogs.language');
      document.documentElement.lang = previous;
      vi.resetModules();
    }
  });

  it('uses Chinese messages and formats when the document language is zh-CN', async () => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = 'zh-CN';
    vi.resetModules();
    try {
      const { locale, t: localize } = await import('./i18n');
      const { formatDateTime, formatList, formatOrdinal, formatScaled } = await import('./format');
      expect(locale).toBe('zh-CN');
      expect(localize('game.forever')).toBe('无限服');
      expect(localize('raid.progress', { size: 40, killed: 2, total: 3 })).toBe('40 人团本 · 本日志已击杀 2/3 个首领');
      expect(localize('cutoff.until', { nth: formatOrdinal(2) })).toBe('截至第2次死亡');
      expect(formatList(['甲', '乙', '丙'])).toBe('甲、乙和丙');
      expect(formatDateTime(Date.UTC(2026, 9, 7, 18, 58))).toBe('2026年10月7日 · 18:58');
      expect(formatScaled(951_060_000)).toBe('9.51亿');
      expect(formatScaled(2_260_000)).toBe('226万');
    } finally {
      document.documentElement.lang = previous;
      vi.resetModules();
    }
  });
});

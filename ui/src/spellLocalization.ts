import type { DataGame } from './api/types';
import reviewedSpellText from './spellLocalizationSupplement.json';
import { currentSpellNameGame } from './currentGame';
import { classicRaidData, isClassicRaidGame, loadClassicRaidData } from './classicRaidData';
import { foreverSpellInfo } from './foreverAssets';
import { locale, localizeChinese, t } from './i18n/i18n';

type SpellNames = Readonly<Record<number, string>>;
type ReviewedSpell = { name?: string; description?: string; auraDescription?: string; preferDescription?: boolean };
const supplements: Partial<Record<DataGame, Readonly<Record<number, ReviewedSpell>>>> = reviewedSpellText;
const tables = new Map<DataGame, SpellNames>();
const englishTables = new Map<DataGame, SpellNames>();
const requests = new Map<string, Promise<void>>();
const HAN = /\p{Script=Han}/u;

// Observed entries for which the installed Chinese client still supplies English text.
const MANUAL_CHINESE: Partial<Record<DataGame, Readonly<Record<number, ReviewedSpell>>>> = {
  retail: {
    142421: { name: '迅捷治愈', description: '立即治疗目标。' },
    167381: { name: '训练假人打击' },
    171555: { name: '团队标记 6' },
    171556: { name: '团队标记 7' },
    171557: { name: '团队标记 8' },
    182422: { name: '训练装备', description: '与坦克训练假人对练时，装备不会损失耐久度。' },
    1299454: { name: '召唤无眠的阿曼尼灵魂（左侧）' },
    1299460: { name: '召唤无眠的阿曼尼灵魂（右侧）' },
  },
  forever: {
    17950: { name: '暗影之门', description: '将一名敌人传送到通灵学院内六处地点之一。' },
    20240: { name: '反击风暴', description: '反击风暴触发的反击伤害。' },
    24313: { name: '鬼影特效' }, // Shade Visual
  },
};

export function manualChineseSpell(game: DataGame, spellId: number): ReviewedSpell | undefined {
  const original = MANUAL_CHINESE[game]?.[spellId];
  const supplement = supplements[game]?.[spellId];
  return original && supplement ? { ...original, ...supplement } : supplement ?? original;
}

export function chineseSpellText(text: string | undefined): string | undefined {
  return text && HAN.test(text) ? text : undefined;
}

/** The application loads the active client's names before showing reports. */
export function loadLocalizedSpellNames(game: DataGame | null, language = locale): Promise<void> {
  if (isClassicRaidGame(game)) return loadClassicRaidData(game);
  const target = language === 'en-US' ? englishTables : tables;
  if (!game || target.has(game)) return Promise.resolve();
  const path = language === 'en-US' ? 'aura-spells/' + game + '-en-US/names.json' : 'spell-names-zh-CN/' + game + '.json';
  const pending = requests.get(path);
  if (pending) return pending;
  const request = fetch(import.meta.env.BASE_URL + path)
    .then(async response => {
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) return;
      const data = await response.json() as { game?: DataGame; spells?: SpellNames } | null;
      if (data?.game === game && data.spells && typeof data.spells === 'object') target.set(game, data.spells);
    }).catch(() => undefined).finally(() => { requests.delete(path); });
  requests.set(path, request);
  return request;
}

/** Render names by ID while preserving the names used as log and filter keys. */
export function localizedSpellLabel(spellId: number, logged?: string | null, game = currentSpellNameGame()): string {
  if (spellId === 0) return t('overview.melee');
  if (locale === 'en-US') {
    if (logged && !HAN.test(logged)) return logged;
    const english = game && (englishTables.get(game)?.[spellId] || (game === 'forever' ? foreverSpellInfo(spellId)?.nameEn : undefined));
    return english || logged || t('overview.unknownSpell', { id: spellId });
  }
  const chinese = chineseSpellText(logged ?? undefined) ?? (game
    ? classicRaidData(game)?.spells[spellId]?.name ?? tables.get(game)?.[spellId] ?? manualChineseSpell(game, spellId)?.name
    : undefined);
  return chinese ? localizeChinese(chinese) : logged || t('overview.unknownSpell', { id: spellId });
}

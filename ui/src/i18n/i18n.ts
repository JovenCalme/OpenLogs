import { en } from './en';
import { traditional } from './traditional';
import { zhTW } from './zh-TW';
import { zhCN } from './zh-CN';

export type MessageKey = keyof typeof en;
type Params = Record<string, string | number>;
type Entry = string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>;
export type Catalog = Readonly<Record<MessageKey, Entry>>;

export const languages = { 'zh-TW': '繁體中文', 'zh-CN': '简体中文', 'en-US': 'English' } as const;
export type Locale = keyof typeof languages;
const catalogs: Record<Locale, Catalog> = { 'zh-TW': zhTW, 'zh-CN': zhCN, 'en-US': en };
const preference = 'openlogs.language';

export function matchesTranslation(key: MessageKey, text: string): boolean {
  return Object.values(catalogs).some(catalog => catalog[key] === text);
}

function initialLocale(): Locale {
  try {
    const saved = globalThis.localStorage?.getItem(preference);
    if (saved && Object.hasOwn(languages, saved)) return saved as Locale;
  } catch { /* Storage may be disabled in a private window. */ }
  const language = globalThis.document?.documentElement.lang || globalThis.navigator?.language || '';
  if (/^zh-(?:Hant|TW|HK|MO)\b/i.test(language)) return 'zh-TW';
  return /^zh\b/i.test(language) ? 'zh-CN' : 'en-US';
}

export let locale = initialLocale();
export let isChinese = locale !== 'en-US';
if (globalThis.document) document.documentElement.lang = locale;

export function localizeChinese(text: string, language: string = locale): string {
  return language === 'zh-TW' ? traditional(text) : text;
}

const listeners = new Set<() => void>();
export function subscribeLocale(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let pluralRules = new Intl.PluralRules(locale);
let countFormat = new Intl.NumberFormat(locale);

export function setLocale(next: Locale) {
  if (next === locale) return;
  try { localStorage.setItem(preference, next); } catch { /* Session-only selection. */ }
  locale = next;
  isChinese = next !== 'en-US';
  document.documentElement.lang = next;
  pluralRules = new Intl.PluralRules(next);
  countFormat = new Intl.NumberFormat(next);
  listeners.forEach(listener => listener());
}

export function t(key: MessageKey, params: Params = {}): string {
  const entry = catalogs[locale][key];
  const template =
    typeof entry === 'string'
      ? entry
      : (entry[pluralRules.select(Number(params.count ?? 0))] ?? entry.other ?? key);
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    if (!(name in params)) return placeholder;
    const value = params[name];
    return name === 'count' && typeof value === 'number' ? countFormat.format(value) : String(value);
  });
}

/** The message split at its `{slot}` placeholder, for putting a control in that place. */
export function tAround(key: MessageKey, slot: string, params: Params = {}): [string, string] {
  const [before = '', after = ''] = t(key, params).split(`{${slot}}`);
  return [before, after];
}

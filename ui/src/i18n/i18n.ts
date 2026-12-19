import { en } from './en';
import { zhCN } from './zh-CN';

export type MessageKey = keyof typeof en;
type Params = Record<string, string | number>;
type Entry = string | Readonly<Partial<Record<Intl.LDMLPluralRule, string>>>;
export type Catalog = Readonly<Record<MessageKey, Entry>>;

/** Use the page language for messages and Intl formatting. */
export const locale = globalThis.document?.documentElement.lang.toLowerCase() === 'zh-cn' ? 'zh-CN' : 'en-US';
const catalog: Catalog = locale === 'zh-CN' ? zhCN : en;

const pluralRules = new Intl.PluralRules(locale);
/** `count` is a quantity: grouped like every other number in the UI. */
const countFormat = new Intl.NumberFormat(locale);

export function t(key: MessageKey, params: Params = {}): string {
  const entry = catalog[key];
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

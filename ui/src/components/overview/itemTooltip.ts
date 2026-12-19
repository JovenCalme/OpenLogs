import type { DataGame, GearItem, Setup } from '../../api/types';
import { IN_DESKTOP_APP } from '../../build';
import { locale } from '../../i18n/i18n';
import { createTooltipHook } from '../tooltipRequest';

export type ItemContext = Pick<Setup, 'gear' | 'stats' | 'layoutKey'>;
export interface ItemLine {
  text: string;
  right?: string;
  tone?: 'gold' | 'green' | 'muted' | 'equipped' | 'socket';
  gem?: number;
  enchant?: boolean;
}

export function tooltipUrl(game: DataGame, item: GearItem) {
  if (game !== 'retail' && game !== 'forever') return null;
  if (item.itemId <= 0 || !Number.isSafeInteger(item.itemId) || !item.itemLevel) return null;
  const params = new URLSearchParams({ dataEnv: game === 'forever' ? '16' : '1', locale: '4', ilvl: String(item.itemLevel) });
  if (item.bonusIds?.length) params.set('bonus', item.bonusIds.join(':'));
  if (item.enchantIds[0]) params.set('ench', String(item.enchantIds[0]));
  if (item.gems.length) {
    params.set('gems', item.gems.map(g => g.itemId).join(':'));
    params.set('gemilvls', item.gems.map(g => g.itemLevel).join(':'));
  }
  return 'https://nether.wowhead.com/tooltip/item/' + item.itemId + '?' + params;
}

const entities: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', '#39': "'" };
const plain = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&([a-z]+|#39);/gi, (all, key) => entities[key] ?? all)
  .replace(/[\u0000-\u001f\u200b]/g, '').replace(/\s+/g, ' ').trim()
  .replace(/^使用:\s*使用：/, '使用：').replace(/\[([\d.]+)% of Attack Power\]/g, '攻击强度的$1%')
  .replace(/\[([\d.]+)% of Spell Power\]/g, '法术强度的$1%');

const primaryNames: Record<string, string> = { strength: '力量', agility: '敏捷', intellect: '智力' };

// The response is untrusted. Convert layout markers to lines of text only.
// No DOM nodes, styles, links or remote image URLs are inserted into the app.
export function itemLines(source: string, item: GearItem | null, setup?: ItemContext): ItemLine[] | null {
  if (item && Number(source.match(/<!--ilvl-->(\d+)/)?.[1]) !== item.itemLevel) return null;
  const primary = primaryNames[setup?.stats.find(stat => stat.primary)?.key ?? ''];
  const equipped = new Set((setup?.gear ?? (item ? [item] : [])).map(g => g.itemId));
  const pieces = new Set(Array.from(source.matchAll(/<!--si(\d+)-->/g), m => Number(m[1])));
  const worn = [...pieces].filter(id => equipped.has(id)).length;
  const rows = source
    .replace(/<!--nstart-->[\s\S]*?<!--nend-->/g, '')
    .replace(/<!--itemeffectspec(\d+):\d+-->([\s\S]*?)<!--itemeffectspec-->/g, (_, spec, body) =>
      !setup?.layoutKey || Number(spec) === setup.layoutKey ? body : '')
    .replace(/<div class="whtt-extra[^"]*">[\s\S]*?<\/div>/g, '')
    .replace(/<span class="money(gold|silver|copper)">(\d+)<\/span>/g, (_, coin, amount) =>
      amount + ({ gold: '金', silver: '银', copper: '铜' } as Record<string, string>)[coin])
    .replace(/<img\b[^>]*?quality[^>]*?tier(\d+)\.png[^>]*>/gi, ' T$1')
    .replace(/\[([力量敏捷智 or]+)\]/g, (_, attrs: string) => primary && attrs.split(' or ').includes(primary) ? primary : attrs.replaceAll(' or ', '或'))
    .split(/<br\s*\/?>|<\/?(?:table|tr|div)\b[^>]*>/i);
  const result: ItemLine[] = [];
  let gem = 0;
  for (const row of rows) {
    const [left, right] = row.split(/<th\b[^>]*>/i);
    const text = plain(left);
    if (!text || /^物品等级[：:]/.test(text)) continue;
    const member = row.match(/<!--si(\d+)-->/);
    const bonus = text.match(/^\((\d+)\)\s*(?:组合|套装)/);
    const line: ItemLine = { text, right: right ? plain(right) : undefined };
    if (member) line.tone = equipped.has(Number(member[1])) ? 'equipped' : 'muted';
    else if (bonus) line.tone = worn >= Number(bonus[1]) ? 'green' : 'muted';
    else if (row.includes('item-set=')) {
      line.text = text.replace(/\(\d+\/(\d+)\)/, '(' + worn + '/$1)');
      line.tone = 'gold';
    } else if (row.includes('<!--gem')) {
      line.gem = gem++;
      line.tone = 'socket';
    } else if (row.includes('<!--ee')) {
      line.enchant = true;
      line.tone = 'green';
    } else if (row.includes('class="q2"') || row.includes('color: #')) line.tone = 'green';
    else if (row.includes('class="q"')) line.tone = 'gold';
    else if (/^耐久[度]?[：:]/.test(text)) {
      // Combat logs don't include the remaining durability.
      line.text = text.replace(/^耐久度?[：:]\s*\d+\s*\/\s*/, '耐久上限 ');
    } else if (text.startsWith('售价')) line.tone = 'muted';
    if (line.tone === undefined && /^装备[：:]|^使用[：:]|^击中时可能/.test(text)) line.tone = 'green';
    result.push(line);
  }
  return result.length ? result : null;
}

const useRemoteItemTooltip = createTooltipHook((data, item: GearItem) => {
  const text = (data as { tooltip?: unknown } | null)?.tooltip;
  return typeof text === 'string' && text.length <= 100000 && /\p{Script=Han}/u.test(text) && itemLines(text, item) ? text : null;
});

export function useItemTooltip(game: DataGame, item: GearItem, setup?: ItemContext) {
  const url = IN_DESKTOP_APP && locale === 'zh-CN' ? tooltipUrl(game, item) : null;
  const text = useRemoteItemTooltip(url, item);
  return { lines: text ? itemLines(text, item, setup) : null, pending: text === undefined };
}

// Consumables are unscaled. Never send a fabricated equipment level.
const useConsumableLines = createTooltipHook((data, _id: number) => {
  const text = (data as { tooltip?: unknown } | null)?.tooltip;
  return typeof text === 'string' && text.length <= 100000 && /\p{Script=Han}/u.test(text) ? itemLines(text, null) : null;
});

export function useConsumableTooltip(game: DataGame, id?: number) {
  // Classic clients use their own local catalogues.
  const url = (game === 'retail' || game === 'forever') && IN_DESKTOP_APP && locale === 'zh-CN' && id && id > 0 && Number.isSafeInteger(id)
    ? 'https://nether.wowhead.com/tooltip/item/' + id + '?dataEnv=' + (game === 'forever' ? '16' : '1') + '&locale=4'
    : null;
  return useConsumableLines(url, id ?? 0);
}

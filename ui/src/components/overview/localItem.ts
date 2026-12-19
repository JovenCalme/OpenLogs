import type { DataGame, GearItem } from '../../api/types';
import { useHoverData } from '../hoverData';
import { scaledStats, type ScalingBonuses, type ScalingTable } from './itemScaling';
import type { ItemContext, ItemLine } from './itemTooltip';

interface BaseItems {
  items: Record<number, {
    slot?: string;
    type?: string;
    bind?: string;
    classes?: string[];
    setId?: number;
    speedMs?: number;
    sockets?: number;
    flavor?: string;
  }>;
  sets: Record<number, { name: string; members: [number, string][] }>;
}

interface ItemEffects {
  items: Record<number, string[]>;
  bonusItems: Record<number, string[]>;
  enchants: Record<number, string>;
  gems: Record<number, string>;
  sets: Record<number, { count: number; specId: number; text: string }[]>;
}

interface Limits {
  requiredLevel?: number;
  limitName?: string;
  limitCount?: number;
}

interface ItemBonuses {
  bonus: Record<number, ScalingBonuses['bonus'][number] & Limits & {
    source?: string;
    track?: { level: number; name?: string; max?: number };
  }>;
  items: Record<number, Limits & { maxOwned?: number; quality?: number; source?: string; sellPrice?: number; unique?: boolean }>;
}

function price(copper: number) {
  return [Math.floor(copper / 10000), Math.floor(copper / 100) % 100, copper % 100]
    .map((value, i) => value ? value + ['金', '银', '铜'][i] : '').filter(Boolean).join(' ');
}

// A null game disables every fallback request, including while the online lookup is pending.
export function useLocalItem(game: DataGame | null, item: GearItem, setup?: ItemContext) {
  const base = useHoverData<BaseItems>(game, 'base-');
  const scaling = useHoverData<ScalingTable>(game, 'scaling-');
  const bonuses = useHoverData<ItemBonuses>(game, 'bonus-');
  const effects = useHoverData<ItemEffects>(game, 'effects-');
  const rows: ItemLine[] = [];
  const data = base?.items[item.itemId];
  const meta = bonuses?.items[item.itemId];
  const ids = item.bonusIds ?? [];
  const variants = ids.flatMap(id => bonuses?.bonus[id] ?? []);
  const quality = variants.reduce((q, v) => v.quality ?? q, meta?.quality);
  const requiredLevel = variants.reduce((level, v) => v.requiredLevel ?? level, meta?.requiredLevel);
  const track = variants.find(v => v.track)?.track;
  for (const text of new Set([meta?.source, ...variants.map(v => v.source)])) if (text) rows.push({ text, tone: 'green' });
  if (track) {
    const rank = String(track.level) + (track.max ? '/' + track.max : '');
    rows.push({ text: '升级：' + (track.name ?? '') + ' ' + rank, tone: 'gold' });
  }
  if (data?.bind) rows.push({ text: data.bind });
  const limit = variants.find(v => v.limitName) ?? meta;
  if (limit?.limitName) rows.push({ text: '装备唯一：' + limit.limitName + (limit.limitCount ? '（' + limit.limitCount + '）' : '') });
  else if (meta?.unique) rows.push({ text: '装备唯一' });
  else if (meta?.maxOwned === 1) rows.push({ text: '唯一' });
  if (data?.slot || data?.type) rows.push({ text: data.slot ?? '', right: data.type });
  const primary = setup?.stats.find(s => s.primary)?.key;
  const stats = game && scaling ? scaledStats(game, item, scaling, primary, bonuses) : [];
  for (const line of stats) {
    const [text, right] = line.split(/\s+(?=速度 )/);
    const secondary = /^\+.*(急速|爆击|精通|全能|吸血|闪避|加速)$/.test(text);
    rows.push({ text, right, tone: secondary ? 'green' : undefined });
  }
  if (data?.speedMs && !stats.some(text => text.includes('速度'))) rows.push({ text: '速度 ' + (data.speedMs / 1000).toFixed(2) });
  for (let i = item.gems.length; i < (data?.sockets ?? 0); i++) rows.push({ text: '空插槽', tone: 'muted' });
  if (data?.classes?.length) rows.push({ text: '职业：' + data.classes.join('、') });
  if (requiredLevel) rows.push({ text: '需要等级 ' + requiredLevel });
  const procs = [...(effects?.items[item.itemId] ?? []), ...ids.flatMap(id => effects?.bonusItems[id] ?? [])];
  for (const text of new Set(procs)) rows.push({ text, tone: 'green' });
  const set = data?.setId && base?.sets[data.setId];
  if (set && data?.setId && setup) {
    const worn = new Set(setup.gear.map(g => g.itemId));
    const count = set.members.filter(([id]) => worn.has(id)).length;
    rows.push({ text: set.name + ' (' + count + '/' + set.members.length + ')', tone: 'gold' });
    for (const [id, text] of set.members) rows.push({ text, tone: worn.has(id) ? 'equipped' : 'muted' });
    for (const effect of effects?.sets[data.setId] ?? []) {
      if (effect.specId && effect.specId !== setup.layoutKey) continue;
      rows.push({ text: '(' + effect.count + ') 套装：' + effect.text, tone: count >= effect.count ? 'green' : 'muted' });
    }
  }
  if (data?.flavor) rows.push({ text: data.flavor, tone: 'gold' });
  if (meta?.sellPrice) rows.push({ text: '基础售价 ' + price(meta.sellPrice), tone: 'muted' });
  return { rows, quality, gems: effects?.gems, enchants: effects?.enchants };
}

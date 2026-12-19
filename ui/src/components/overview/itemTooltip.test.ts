import { expect, it } from 'vitest';
import type { GearItem } from '../../api/types';
import { itemLines, tooltipUrl, type ItemContext } from './itemTooltip';

const item: GearItem = { slot: 'head', itemId: 271474, itemLevel: 334, enchantIds: [8017, 0, 0], bonusIds: [6652, 13696], gems: [{ itemId: 240888, itemLevel: 295 }] };
const setup: ItemContext = {
  gear: [item, { ...item, itemId: 271477, slot: 'chest' }],
  layoutKey: 250,
  stats: [{ key: 'strength', primary: true, values: [2500] }],
};

it('keeps clients and gear variants separate and sends no player data', () => {
  const url = new URL(tooltipUrl('retail', item)!);
  expect(url.origin).toBe('https://nether.wowhead.com');
  expect(Object.fromEntries(url.searchParams)).toEqual({ dataEnv: '1', locale: '4', ilvl: '334', bonus: '6652:13696', ench: '8017', gems: '240888', gemilvls: '295' });
  expect(new URL(tooltipUrl('forever', item)!).searchParams.get('dataEnv')).toBe('16');
  expect(tooltipUrl('pandaria', item)).toBeNull();
  expect(tooltipUrl('retail', { ...item, bonusIds: [] })).not.toBe(url.href);
});

it('uses the logged spec and equipment to select active stats and set bonuses', () => {
  const rows = itemLines([
    '物品等级：<!--ilvl-->334', '<!--stat74-->+189 [力量 or 智力]', '<!--ee15:0-->附魔<img src="x" onerror="notTrusted()">',
    '<!--gem15:0-->+17 急速', '耐久: 90 / 100', '<a href="/cn/item-set=2055">套装</a> (0/3)',
    '<!--si271474-->甲', '<!--si271477-->乙', '<!--si271475-->丙',
    '<!--itemeffectspec250:0-->(2) 组合 鲜血<!--itemeffectspec-->',
    '<!--itemeffectspec251:0-->(2) 组合 冰霜<!--itemeffectspec-->',
    '<!--itemeffectspec250:0-->(3) 组合 鲜血<!--itemeffectspec-->',
  ].join('<br>'), item, setup)!;
  expect(rows.map(row => row.text)).toEqual(['+189 力量', '附魔', '+17 急速', '耐久上限 100', '套装 (2/3)', '甲', '乙', '丙', '(2) 组合 鲜血', '(3) 组合 鲜血']);
  expect(rows[1].enchant).toBe(true);
  expect(rows[2].gem).toBe(0);
  expect(rows.slice(-5).map(row => row.tone)).toEqual(['equipped', 'equipped', 'muted', 'green', 'muted']);
});

it('rejects wrong levels or missing level markers and preserves weapon columns', () => {
  expect(itemLines('<!--ilvl-->333<br>+800', item)).toBeNull();
  expect(itemLines('unavailable', item)).toBeNull();
  expect(itemLines('物品等级：<!--ilvl-->334<table><tr><td>347 - 646</td><th>速度 3.60</th></tr></table>', item)).toEqual([{ text: '347 - 646', right: '速度 3.60' }]);
});

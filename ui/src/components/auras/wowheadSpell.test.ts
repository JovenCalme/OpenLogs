import { describe, expect, it } from 'vitest';
import { parseSpellTooltip } from './wowheadSpell';

const heading = (id: number, name: string, facts = '') =>
  `<table><tr><td><a class="whtt-name" href="/forever/cn/spell=${id}/${name}"><b>${name}</b></a>${facts}</td></tr></table>`;
const body = (html: string) => `<table><tr><td><div class="q">${html}</div></td></tr></table>`;

describe('parseSpellTooltip', () => {
  it('extracts the spell body and separate fact lines from nested tables', () => {
    const tooltip = heading(47528, '心灵冰冻',
      '<div>天赋</div>15 码范围<table><tr><td>瞬发</td><th><!--cooldownText-->15\u200b秒 冷却<!--baseCooldown:15秒--></th></tr></table><div>需要 死亡骑士</div>')
      + body('打断目标施法，并使该系法术在5秒内无法施放。');
    expect(parseSpellTooltip({ tooltip }, 47528)).toEqual({
      name: '心灵冰冻',
      description: '打断目标施法，并使该系法术在5秒内无法施放。',
      auraDescription: undefined,
      facts: ['天赋', '15 码范围', '瞬发', '15秒 冷却', '需要 死亡骑士'],
    });
  });

  it('keeps a separate aura, strips control characters and localizes scaling formulas', () => {
    const tooltip = heading(116, '寒冰箭',
      '<table><tr><td>2% 法力值 值</td><th>40 码范围</th></tr></table>1.75\u200b秒 施法时间<div>需要 法师</div><span>需要等级 1</span>')
      + body('造成([244.8% of Spell Power])点冰霜伤害，另附([20% of Attack Power])点伤害。');
    const buff = '<table><tr><td><b>寒冰箭</b></td><th>魔法</th></tr></table>'
      + '<table><tr><td>移动速度降低40%。<br><span>持续5\u200b秒</span></td>';
    expect(parseSpellTooltip({ tooltip, buff }, 116)).toEqual({
      name: '寒冰箭',
      description: '造成（244.8%法术强度）点冰霜伤害，另附（20%攻击强度）点伤害。',
      auraDescription: '移动速度降低40%。\n持续5秒',
      facts: ['2% 法力值', '40 码范围', '1.75秒 施法时间', '需要 法师', '需要等级 1'],
    });
  });

  it('uses only text from an inert response and ignores active markup and English lines', () => {
    const tooltip = heading(408521, '激流') + body([
      '<script>恶意文本</script>',
      '<style>隐藏内容</style>',
      '<img src="https://example.test/pixel" onerror="throw new Error()">',
      '<svg><text>不是说明</text></svg>',
      '<span>Raw English</span><br>',
      '造成(<!--ppl-->18.8 * <!--split-->1)点伤害。',
    ].join(''));
    expect(parseSpellTooltip({ tooltip }, 408521)?.description).toBe('造成（18.8 × 1）点伤害。');
  });

  it('rejects unknown data, another spell ID and a response with no Chinese body', () => {
    expect(parseSpellTooltip({ error: 'Entity not found' }, 47528)).toBeNull();
    expect(parseSpellTooltip({ tooltip: heading(116, '寒冰箭') + body('造成冰霜伤害。') }, 47528)).toBeNull();
    expect(parseSpellTooltip({ tooltip: heading(116, '寒冰箭') + body('Raw English') }, 116)).toBeNull();
    expect(parseSpellTooltip({ tooltip: '<table><tr><td>无法验证编号</td></tr></table>' + body('造成伤害。') }, 116)).toBeNull();
  });
});

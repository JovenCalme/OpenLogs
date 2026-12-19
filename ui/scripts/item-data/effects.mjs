/** Rebuild equipment effects from version-matched Lycheedev DB2 exports via CSV. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const repo = new URL('../../../', import.meta.url);
const stage = 'target/zh117-effects/';
const read = path => readFileSync(new URL(path, repo), 'utf8').replace(/^\uFEFF/, '');
const save = (path, value) => writeFileSync(new URL(path, repo), value);
const tables = {};
const zh = /\p{Script=Han}/u;
const csvCell = value => `"${JSON.stringify(value ?? null).replaceAll('"', '""')}"`;
const parseCells = line => [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)]
  .map(([, cell]) => JSON.parse(cell.replaceAll('""', '"')));

function importViaCsv(game, name, source, cols) {
  const { ok, data, error } = JSON.parse(read(source));
  assert(ok && data && !data.coverage?.truncated, `${source}: ${error?.message ?? 'truncated'}`);
  const rows = data.rows.map(row => new Map(Object.entries(row).map(([key, value]) => [key.toLowerCase(), value])));
  const csv = [cols.map(csvCell).join(','), ...rows.map(row => cols.map(key => csvCell(row.get(key.toLowerCase()))).join(','))].join('\n') + '\n';
  const path = `${stage}${game}-${name}.csv`;
  save(path, csv);
  const [header, ...lines] = read(path).trimEnd().split('\n');
  const keys = parseCells(header);
  const parsed = lines.map(line => Object.fromEntries(parseCells(line).map((cell, index) => [keys[index], cell])));
  assert.equal(parsed.length, rows.length);
  assert(parsed.every(row => Object.keys(row).length === keys.length), `Invalid CSV: ${path}`);
  tables[game][name] = { source, rows: parsed.length, encrypted: data.coverage?.gap_summary?.encrypted_rows ?? data.scans?.[0]?.gap_summary?.encrypted_rows ?? 0 };
  return parsed;
}

const auraPacker = read('ui/scripts/pack-aura-spells.mjs');
const begin = auraPacker.indexOf('function setIdentical(');
const end = auraPacker.indexOf('// Round-robin shards');
assert(begin >= 0 && end > begin);
const textReader = new Function('effects', 'miscellaneous', 'durations', auraPacker.slice(begin, end) + '\nreturn spellTextReader;');
const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2, useGrouping: false });
const durationFormat = new Intl.NumberFormat('zh-CN', { style: 'unit', unit: 'second', unitDisplay: 'long' });
const clean = value => (value ?? '').replace(/\|A:[^|]+\|a|\|T[^|]+\|t|\|c[0-9a-f]{8}|\|cn\w+:|\|r/gi, '')
  .replace(/…\.\d+/g, '…').replace(/…{2,}/g, '…').trim();
const plain = value => zh.test(value) && !/[$<>|]|\?[a-z]+\d+\[/i.test(value) ? value : '';
const byId = rows => new Map(rows.map(row => [row.ID, row]));
const push = (map, id, entry) => (map[id] ??= []).push(entry);
const cooldownText = ms => ms >= 60000 && ms % 60000 === 0
  ? `${ms / 60000} 分钟` : `${numbers.format(ms / 1000)} 秒`;

const fields = {
  ItemXItemEffect: ['ItemID', 'ItemEffectID'],
  ItemEffect: ['ID', 'SpellID', 'TriggerType', 'CoolDownMSec', 'CategoryCoolDownMSec', 'ChrSpecializationID', 'PlayerConditionID'],
  ItemSetSpell: ['ItemSetID', 'SpellID', 'ChrSpecID', 'Threshold', 'TraitSubTreeID'],
  ItemSet: ['ID', 'Name_lang', 'ItemID'],
  GemProperties: ['ID', 'Enchant_ID'],
  ItemSparse: ['ID', 'Gem_properties', 'Description_lang'],
  ItemBonus: ['Type', 'ParentItemBonusListID', 'Value'],
  SpellItemEnchantment: ['ID', 'Name_lang', 'Effect', 'EffectArg', 'EffectPointsMin', 'EffectScalingPoints'],
  SpellCooldowns: ['SpellID', 'DifficultyID', 'RecoveryTime', 'CategoryRecoveryTime'],
  SpellAuraOptions: ['SpellID', 'DifficultyID', 'ProcCategoryRecovery'],
};
const effectColumns = ['SpellID','EffectIndex','ScalingClass','Variance','Coefficient','BonusCoefficientFromAP','EffectRealPointsPerLevel','EffectPointsPerResource','ResourceCoefficient','EffectBasePointsF','EffectAuraPeriod'];
const statNames = { 4: '力量', 5: '智力', 6: '精神', 7: '耐力', 13: '闪避', 14: '招架', 32: '爆击', 36: '急速', 40: '全能', 49: '精通', 61: '吸血', 62: '加速', 63: '闪避', 71: '力量／敏捷／智力', 72: '敏捷／力量', 73: '敏捷／智力', 74: '力量／智力' };

const audit = {};
for (const game of ['retail', 'forever']) {
  tables[game] = {};
  const retail = game === 'retail';
  const paths = retail ? 'target/zh115-spells/' : 'target/forever-71427/';
  const local = (name, cols) => importViaCsv(game, name, `${stage}${game}-${name}.json`, cols);
  const forms = Object.fromEntries(Object.entries(fields).map(([name, cols]) => [name, local(name, cols)]));
  const spells = importViaCsv(game, 'Spell', paths + (retail ? 'retail-spell.json' : 'forever-zhCN.json'), ['ID', 'Description_lang', 'AuraDescription_lang']);
  const names = importViaCsv(game, 'SpellName', retail ? 'target/zh114-talents/SpellName.json' : paths + 'forever-names-zhCN.json', ['ID', 'Name_lang']);
  const effects = importViaCsv(game, 'SpellEffect', retail ? stage + 'retail-priority-effects.json' : paths + 'forever-effects.json', effectColumns);
  const misc = importViaCsv(game, 'SpellMisc', paths + (retail ? 'retail-SpellMisc.json' : 'forever-misc.json'), ['SpellID', 'DurationIndex']);
  const durations = importViaCsv(game, 'SpellDuration', paths + (retail ? 'retail-SpellDuration.json' : 'forever-duration.json'), ['ID','Duration','MaxDuration','DurationPerLevel','DurationPerResource']);
  const nameMap = new Map(names.filter(row => zh.test(row.Name_lang)).map(row => [row.ID, row.Name_lang]));
  const normalize = text => clean(text)
    .replace(/\$ec\d+(?:[a-z]\d+)?/gi, '…')
    .replace(/(?<!\$)\?(?=[a-z][a-z0-9!&|]*\d\[)/gi, () => '$?');
  const normalized = spells.map(row => ({ ID: row.ID, Description_lang: normalize(row.Description_lang), AuraDescription_lang: normalize(row.AuraDescription_lang) }));
  const readText = textReader({rows: effects}, {rows: misc}, {rows: durations})(normalized, nameMap, numbers, durationFormat, '施法者');
  const describe = id => plain(clean(readText(id, 'Description_lang'))) || plain(clean(readText(id, 'AuraDescription_lang')));
  const cooldowns = new Map();
  for (const row of forms.SpellCooldowns) {
    if (row.DifficultyID !== 0) continue;
    const time = Math.max(row.RecoveryTime, row.CategoryRecoveryTime);
    cooldowns.set(row.SpellID, cooldowns.has(row.SpellID) && cooldowns.get(row.SpellID) !== time ? null : time);
  }
  const procCooldowns = new Map();
  for (const { DifficultyID, SpellID, ProcCategoryRecovery } of forms.SpellAuraOptions) {
    if (DifficultyID !== 0) continue;
    procCooldowns.set(SpellID, procCooldowns.has(SpellID) && procCooldowns.get(SpellID) !== ProcCategoryRecovery ? null : ProcCategoryRecovery);
  }
  function withProcCooldown(text, spellId) {
    const ms = procCooldowns.get(spellId);
    return ms > 0 ? `${text}（触发冷却 ${cooldownText(ms)}）` : text;
  }
  const itemEffects = byId(forms.ItemEffect);
  function itemEffect(id) {
    const row = itemEffects.get(id);
    if (!row || row.ChrSpecializationID || row.PlayerConditionID) return '';
    const text = describe(row.SpellID);
    const label = ({ 0: '使用', 1: '装备', 2: '命中时' })[row.TriggerType];
    if (!text || !label) return '';
    const ms = Math.max(row.CoolDownMSec, row.CategoryCoolDownMSec);
    const cd = ms > 0 ? ms : row.TriggerType === 0 ? cooldowns.get(row.SpellID) : null;
    const prefix = new RegExp(`^${label}[：:]\\s*`);
    const line = `${label}：${text.replace(prefix, '')}`;
    if (cd > 0) return `${line}（冷却 ${cooldownText(cd)}）`;
    return row.TriggerType === 0 ? line : withProcCooldown(line, row.SpellID);
  }

  const out = { items: {}, sets: {}, gems: {}, enchants: {}, bonusItems: {} };
  for (const { ItemID, ItemEffectID } of forms.ItemXItemEffect) {
    const effect = itemEffect(ItemEffectID);
    if (effect) push(out.items, ItemID, effect);
  }
  for (const { Type, ParentItemBonusListID, Value } of forms.ItemBonus) {
    if (Type !== 23) continue;
    const effect = itemEffect(Value[0]);
    if (effect) push(out.bonusItems, ParentItemBonusListID, effect);
  }
  for (const { ItemSetID, SpellID, ChrSpecID, Threshold, TraitSubTreeID } of forms.ItemSetSpell) {
    // A hero-tree condition cannot be expressed by a specialization filter.
    const text = TraitSubTreeID ? '' : describe(SpellID);
    if (text) push(out.sets, ItemSetID, { count: Threshold, specId: ChrSpecID, text });
  }
  for (const bonuses of Object.values(out.sets)) bonuses.sort((a, b) => a.count - b.count || a.specId - b.specId);
  for (const row of forms.SpellItemEnchantment) {
    const parts = [];
    const labelExplainsAmounts = /\$[kK][1-3]/.test(row.Name_lang);
    const amount = index => row.EffectScalingPoints[index] || !row.EffectPointsMin[index] ? '…' : numbers.format(row.EffectPointsMin[index]);
    const label = plain(clean(row.Name_lang.replace(/\$[kK]([1-3])/g, (_, n) => amount(Number(n) - 1))));
    if (label) parts.push(label);
    for (const [index, kind] of row.Effect.entries()) {
      const id = row.EffectArg[index];
      if (kind === 5 && statNames[id] && !(label && labelExplainsAmounts)) parts.push(`+${amount(index)} ${statNames[id]}`);
      if (kind === 1 || kind === 3 || kind === 7) {
        const effect = describe(id);
        if (effect) parts.push(withProcCooldown(effect, id));
      }
    }
    if (parts.length) out.enchants[row.ID] = [...new Set(parts)].join('。').replace(/。(?=。)/g, '');
  }
  const gemProperties = byId(forms.GemProperties);
  for (const row of forms.ItemSparse) {
    const gem = gemProperties.get(row.Gem_properties);
    if (gem && out.enchants[gem.Enchant_ID]) out.gems[row.ID] = out.enchants[gem.Enchant_ID];
  }
  for (const effects of [out.items, out.bonusItems]) {
    for (const [id, lines] of Object.entries(effects)) effects[id] = [...new Set(lines)];
  }
  const text = JSON.stringify(out) + '\n';
  save(`ui/public/hover-data/effects-${game}.json`, text);
  audit[game] = { build: retail ? '12.1.7.71423' : '1.60.1.71427', counts: Object.fromEntries(Object.entries(out).map(([key, value]) => [key, Object.keys(value).length])), tables: tables[game], sha256: createHash('sha256').update(text).digest('hex') };
}
save(stage + 'audit.json', JSON.stringify(audit, null, 2) + '\n');
console.log(Object.fromEntries(Object.entries(audit).map(([game, details]) => [game, details.counts])));

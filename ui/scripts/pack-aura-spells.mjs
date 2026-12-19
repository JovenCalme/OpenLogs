/** Pack Lycheedev `data db2` exports into offline localized spell text and cast ranges. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [exportsDir, game, build, selectedLocale] = process.argv.slice(2);
const supportedLocales = [['zh-CN', 'zhCN'], ['en-US', 'enUS']];
if (!exportsDir || !['forever', 'retail'].includes(game) || !/^\d+(\.\d+){3}$/.test(build ?? '')
  || (selectedLocale && !supportedLocales.some(([, language]) => language === selectedLocale))) {
  throw new Error('Usage: node scripts/pack-aura-spells.mjs <exports> <forever|retail> <build> [zhCN|enUS]');
}

async function readTable(name) {
  const file = join(exportsDir, `${game}-${name}.json`);
  const { ok, data, error } = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  if (!ok || data.coverage.truncated) throw new Error(`${file}: ${error?.message ?? 'truncated table'}`);
  return data;
}

const [effects, miscellaneous, durations, spellRanges, rangeMisc] = await Promise.all(
  ['effects', 'misc', 'duration', 'range', 'range-misc'].map(readTable),
);

function setIdentical(index, key, value) {
  // An unresolved or differing variant makes the default too ambiguous to show.
  index.set(key, index.has(key) && index.get(key) !== value ? null : value);
}

const amounts = new Map();
const periods = new Map();
for (const effect of effects.rows) {
  const key = `${effect.SpellID}:${effect.EffectIndex + 1}`;
  const scaled = effect.ScalingClass || effect.Variance || effect.Coefficient || effect.BonusCoefficientFromAP
    || effect.EffectRealPointsPerLevel || effect.EffectPointsPerResource || effect.ResourceCoefficient;
  setIdentical(amounts, key, !scaled && Number.isFinite(effect.EffectBasePointsF) ? effect.EffectBasePointsF : null);
  setIdentical(periods, key, effect.EffectAuraPeriod > 0 ? effect.EffectAuraPeriod / 1000 : null);
}

const durationIds = new Map(durations.rows.map((row) => [row.ID, row]));
const durationBySpell = new Map();
for (const misc of miscellaneous.rows) {
  const duration = durationIds.get(misc.DurationIndex);
  const milliseconds = duration && !duration.DurationPerLevel && !duration.DurationPerResource
    && duration.Duration > 0 && duration.Duration === duration.MaxDuration ? duration.Duration : null;
  setIdentical(durationBySpell, misc.SpellID, milliseconds);
}

/** Ignore talent/level branches with unknown predicates. Balanced groups can nest. */
function removeConditionalText(text) {
  while (text.includes('$?')) {
    const begin = text.indexOf('$?');
    const first = text.indexOf('[', begin);
    if (first < 0) return text.slice(0, begin);
    let stop = first;
    for (let group = 0; group < 2 && text[stop] === '['; group++) {
      let depth = 1;
      for (stop++; stop < text.length && depth > 0; stop++) {
        if (text[stop] === '[') depth++;
        if (text[stop] === ']') depth--;
      }
      if (depth !== 0) return text.slice(0, begin);
    }
    const before = text[begin - 1];
    const after = text[stop];
    const inline = before && after && !/[。.!?！？\n\r]/.test(before) && !/[\n\r]/.test(after);
    text = text.slice(0, begin) + (inline ? '…' : '') + text.slice(stop);
  }
  return text;
}

function plainText(text, id, numbers, durationFormat, resolveReference, auraCaster) {
  const stripped = removeConditionalText(text)
    .replace(/\|c[0-9a-f]{8}|\|r/gi, '')
    .replace(/\$@(spelldesc|spellaura|auradesc|spellname|spellicon)(\d+)\b/gi,
      (_, kind, spell) => resolveReference(kind.toLowerCase(), Number(spell)))
    .replace(/\$@auracaster\b/gi, auraCaster)
    .replace(/\$\{[^{}]*\}|\$<[^<>]*>/g, '…')
    .replace(/\$(?:[LlGg])([^:;]+):[^;]+;/g, '$1')
    .replace(/\$(?:([*/])(\d+);)?(\d*)([sdmwt])(\d*)(?![\w$])/gi, (token, operator, factor, spell, marker, index, offset, source) => {
      const spellId = Number(spell || id);
      const kind = marker.toLowerCase();
      if (!operator && kind === 'd' && !index) {
        const milliseconds = durationBySpell.get(spellId);
        if (milliseconds == null) return '…';
        return source[offset + token.length] === '秒'
          ? numbers.format(milliseconds / 1000) : durationFormat.format(milliseconds / 1000);
      }
      if (!index || !/[st]/.test(kind) || (operator && kind !== 's')) return '…';
      const value = (kind === 't' ? periods : amounts).get(`${spellId}:${index}`);
      if (value == null) return '…';
      if (!operator) return value >= 0 ? numbers.format(value) : '…';
      // These modifiers format an amount in text that supplies the direction itself.
      const magnitude = Math.abs(value);
      const modified = operator === '/' ? magnitude / Number(factor) : magnitude * Number(factor);
      return Number.isFinite(modified) ? numbers.format(modified) : '…';
    })
    .replace(/\$\d*[A-Za-z]+\d*/g, '…')
    .trim();
  // Suppress leftover control codes and require actual language content.
  if (!stripped || /[$<>|]/.test(stripped) || !/\p{Letter}/u.test(stripped)) return '';
  return stripped.length <= 650 ? stripped : '';
}

function spellTextReader(rows, names, numbers, durationFormat, auraCaster) {
  const byId = new Map(rows.map((row) => [row.ID, row]));
  const resolving = new Set();
  function read(id, field) {
    const text = byId.get(id)?.[field];
    const key = `${id}:${field}`;
    if (!text || /^\s*\$@spellname\d+\s*$/i.test(text) || resolving.has(key) || resolving.size >= 24) return '';
    resolving.add(key);
    const description = plainText(text, id, numbers, durationFormat, (kind, linkedId) => {
      if (kind === 'spellicon') return '';
      if (kind === 'spellname') return names.get(linkedId) ?? '…';
      return read(linkedId, kind === 'spelldesc' ? 'Description_lang' : 'AuraDescription_lang') || '…';
    }, auraCaster);
    resolving.delete(key);
    return description;
  }
  return read;
}

// Round-robin shards keep opening a tooltip inexpensive even on the Retail tables.
const shardCount = 64;
const output = new URL('../public/aura-spells/', import.meta.url);
const manifestFile = new URL(`${game}.json`, output);
const previous = selectedLocale ? JSON.parse(await readFile(manifestFile, 'utf8')) : undefined;
await mkdir(output, { recursive: true });
async function writeShards(key, shards) {
  const directory = new URL(`${game}-${key}/`, output);
  await mkdir(directory, { recursive: true });
  await Promise.all(shards.map((shard, i) => writeFile(new URL(`${i}.json`, directory), JSON.stringify(shard) + '\n')));
}

const ranges = {};
for (const { ID, Flags, RangeMin, RangeMax, DisplayName_lang } of spellRanges.rows) {
  if (RangeMin?.length !== 2 || RangeMax?.length !== 2 || [...RangeMin, ...RangeMax].some((n) => !Number.isFinite(n) || n < 0)) continue;
  const self = /^(自身|Self)$/.test(DisplayName_lang);
  // 50,000 is the client's numerical sentinel only on the named Anywhere rows.
  const anywhere = /任意地点|\bAnywhere\b/i.test(DisplayName_lang);
  const [hostileMin, friendlyMin] = RangeMin;
  const [hostileMax, friendlyMax] = RangeMax.map((max) => (anywhere && max === 50_000 ? null : max));
  ranges[ID] = [self ? 1 : 0, Flags, hostileMin, hostileMax, friendlyMin, friendlyMax];
}
const variants = new Map();
for (const { SpellID, DifficultyID, RangeIndex } of rangeMisc.rows) {
  if (!variants.has(SpellID)) variants.set(SpellID, new Map());
  setIdentical(variants.get(SpellID), DifficultyID, ranges[RangeIndex] ? RangeIndex : 0);
}
const rangeShards = Array.from({ length: shardCount }, () => ({}));
let withCastRange = 0;
let varyingByDifficulty = 0;
for (const [spell, byDifficulty] of variants) {
  const known = [...new Set(byDifficulty.values())];
  if (!known.some(Boolean)) continue;
  const baseline = byDifficulty.has(0) ? (byDifficulty.get(0) ?? 0) : (known.length === 1 ? known[0] : 0);
  const differences = [...byDifficulty.entries()].filter(([difficulty, value]) => difficulty !== 0 && value !== baseline);
  // The first value is the default; subsequent difficulty/range pairs are exact overrides.
  rangeShards[spell % shardCount][spell] = differences.length ? [baseline, ...differences.flatMap(([difficulty, value]) => [difficulty, value ?? 0])] : baseline;
  withCastRange++;
  if (differences.length) varyingByDifficulty++;
}
await writeShards('ranges', rangeShards);
await writeFile(new URL(`${game}-ranges.json`, output), JSON.stringify(ranges) + '\n');

const locales = Object.fromEntries(Object.entries(previous?.locales ?? {}).map(([language, locale]) => [
  language, { build: previous.build, ...locale },
]));
for (const [locale, language] of supportedLocales) {
  if (selectedLocale && language !== selectedLocale) continue;
  const [textTable, nameTable] = await Promise.all([readTable(language), readTable(`names-${language}`)]);
  const shards = Array.from({ length: shardCount }, () => ({}));
  const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false });
  const durationFormat = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', unitDisplay: 'long' });
  const names = new Map();
  for (const { ID, Name_lang } of nameTable.rows) {
    const name = Name_lang?.trim();
    if (name && name.length <= 160 && name !== '0') names.set(ID, name);
  }
  const readText = spellTextReader(textTable.rows, names, numbers, durationFormat, language === 'zhCN' ? '施法者' : 'the caster');
  let descriptions = 0;
  for (const { ID } of textTable.rows) {
    const spell = readText(ID, 'Description_lang');
    const aura = readText(ID, 'AuraDescription_lang');
    if (!spell && !aura) continue;
    const name = names.get(ID) ?? '';
    shards[ID % shardCount][ID] = aura && aura !== spell ? [name, spell, aura] : [name, spell];
    descriptions++;
  }
  for (const [id, name] of names) {
    shards[id % shardCount][id] ??= [name];
  }
  locales[language] = {
    build,
    omittedEncryptedSpellRows: textTable.coverage.gap_summary?.encrypted_rows ?? 0,
    omittedEncryptedNameRows: nameTable.coverage.gap_summary?.encrypted_rows ?? 0,
    names: names.size,
    descriptions,
  };
  await writeShards(locale, shards);
  console.log(`${game} ${locale}: ${names.size} localized names, ${descriptions} descriptions`);
}
const manifest = {
  source: 'World of Warcraft CASC with Lycheedev 4.0.1',
  game, build, shardCount, locales,
  castRanges: {
    source: 'SpellMisc.SpellID/DifficultyID/RangeIndex to SpellRange',
    definitions: Object.keys(ranges).length,
    spells: withCastRange,
    varyingByDifficulty,
    omittedEncryptedMiscRows: rangeMisc.coverage.gap_summary?.encrypted_rows ?? 0,
    omittedEncryptedRangeRows: spellRanges.coverage.gap_summary?.encrypted_rows ?? 0,
  },
};
await writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n');

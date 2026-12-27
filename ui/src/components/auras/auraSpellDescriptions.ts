import { useHoverSpells } from '../hoverData';
import { useWowheadSpell } from './wowheadSpell';
import { useEffect, useState } from 'react';
import type { DataGame, Game } from '../../api/types';
import { classicRaidData, classicSpellText, isClassicRaidGame, loadClassicRaidData, type ClassicCastRange, type ClassicRaidSpell } from '../../classicRaidData';
import { foreverSpellInfo } from '../../foreverAssets';
import { foreverRaidCastRange, foreverRaidSpellArea } from '../../foreverRaidClientSpells';
import { formatYards } from '../../i18n/format';
import { locale, localizeChinese, t, type Locale } from '../../i18n/i18n';
import { chineseSpellText, manualChineseSpell } from '../../spellLocalization';
import { useApp } from '../../store';

type TextEntry = string | [name: string, description?: string, auraDescription?: string];
type TextShard = Record<string, TextEntry>;
type RangeLinks = Record<string, number | number[]>;
type CastRange = ClassicCastRange;
type RangeTable = Record<string, CastRange>;

export function classicSpellRange(spell: ClassicRaidSpell | undefined, difficulty = 0): CastRange | undefined {
  if (spell?.castRanges) {
    return spell.castRanges[difficulty] ?? spell.castRanges[0];
  }
  if (spell?.rangeMax === undefined || spell.rangeMax <= 0 || spell.rangeMax >= 50_000) return;
  const minimum = spell.rangeMin ?? 0;
  const [friendlyMin, friendlyMax] = spell.friendlyRange ?? [minimum, spell.rangeMax];
  return [0, 0, minimum, spell.rangeMax, friendlyMin, friendlyMax];
}

export interface SpellDetails {
  name?: string;
  description?: string;
  auraDescription?: string;
  castRange?: CastRange;
}

const SHARD_COUNT = 64;
const REQUEST_CACHE_SIZE = 36;
const requests = new Map<string, Promise<unknown>>();

function readSource<T>(key: string): Promise<T | null> {
  let request = requests.get(key);
  // Keep recently viewed shards, including requests shared by simultaneously visible cards.
  if (request) requests.delete(key);
  else {
    request = fetch(`${import.meta.env.BASE_URL}aura-spells/${key}.json`).then(async (response) => {
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(`Spell details: ${response.status}`);
      return response.json();
    }).catch(() => {
      if (requests.get(key) === request) requests.delete(key);
      return null;
    });
  }
  requests.set(key, request);
  if (requests.size > REQUEST_CACHE_SIZE) {
    const oldest = requests.keys().next().value;
    if (oldest !== undefined) requests.delete(oldest);
  }
  return request as Promise<T | null>;
}

function rangeIndex(link: number | number[] | undefined, difficulty: number | undefined) {
  if (typeof link === 'number') return link;
  if (!Array.isArray(link)) return 0;
  if (difficulty !== undefined) {
    for (let offset = 1; offset + 1 < link.length; offset += 2) {
      if (link[offset] === difficulty) return link[offset + 1];
    }
  }
  return link[0];
}

export async function loadSpellDetails(game: DataGame, language: Locale, spellId: number, difficulty?: number): Promise<SpellDetails> {
  if (!Number.isSafeInteger(spellId) || spellId <= 0) return {};
  const chinese = language !== 'en-US';
  const localize = (value: string | undefined) => value && localizeChinese(value, language);
  if (isClassicRaidGame(game)) {
    await loadClassicRaidData(game);
    const spell = classicRaidData(game)?.spells[spellId];
    return {
      name: chinese ? localize(spell?.name) : undefined,
      description: chinese ? localize(classicSpellText(game, spellId)) : undefined,
      auraDescription: chinese ? localize(classicSpellText(game, spellId, true)) : undefined,
      castRange: classicSpellRange(spell, difficulty),
    };
  }
  const shard = spellId % SHARD_COUNT;
  const [texts, links, ranges] = await Promise.all([
    readSource<TextShard>(`${game}-${chinese ? 'zh-CN' : language}/${shard}`),
    readSource<RangeLinks>(`${game}-ranges/${shard}`),
    readSource<RangeTable>(`${game}-ranges`),
  ]);
  const raw = texts?.[spellId];
  const castRange = ranges?.[rangeIndex(links?.[spellId], difficulty)];
  const manual = chinese ? manualChineseSpell(game, spellId) : undefined;
  const text = (value: string | undefined, reviewed?: string) => {
    if (!chinese) return value || undefined;
    const localized = chineseSpellText(value);
    return reviewed && (!localized || localized.includes('…')) ? reviewed : localized;
  };
  const [name, description, auraDescription] = typeof raw === 'string' ? ['', raw] : raw ?? [];
  return {
    name: localize(text(name, manual?.name)),
    description: localize(manual?.preferDescription && manual.description ? manual.description : text(description, manual?.description)),
    auraDescription: localize(text(auraDescription, manual?.auraDescription)),
    castRange,
  };
}

export function spellDescription(details: SpellDetails & { curated?: string }, aura = false) {
  if (aura && details.auraDescription) return details.auraDescription;
  return details.description ?? details.curated ?? details.auraDescription;
}

type SpellTooltipMode = 'local' | 'spell' | 'aura' | 'talent';

export function useSpellDetails(spellId: number, gameOverride?: Game['kind'], mode: SpellTooltipMode = 'local') {
  const game = useApp((state) => gameOverride ?? state.log?.game?.kind ?? state.log?.dataGame ?? 'retail');
  const difficulty = useApp(({ view, log }) => {
    if (view.kind === 'set') return view.set.difficulty;
    if (view.kind !== 'fight') return undefined;
    return log?.fights.find((fight) => fight.index === view.fightIndex)?.difficulty;
  });
  const online = useWowheadSpell(game, spellId, mode !== 'local');
  const lookup = online === null && spellId > 0 && (game === 'forever' || game === 'retail' || isClassicRaidGame(game)) ? game : null;
  const language = locale;
  const key = `${lookup}:${language}:${spellId}:${difficulty ?? ''}`;
  const [loaded, setLoaded] = useState<{ key: string; details: SpellDetails } | null>(null);
  useEffect(() => {
    if (!lookup) return;
    let active = true;
    void loadSpellDetails(lookup, language, spellId, difficulty).then((details) => {
      if (active) setLoaded({ key, details });
    });
    return () => { active = false; };
  }, [key, lookup, language, spellId, difficulty]);
  const extra = useHoverSpells(lookup);
  const info = lookup === 'forever' ? foreverSpellInfo(spellId) : undefined;
  const details = loaded?.key === key ? loaded.details : undefined;
  const resolveText = (value: string | undefined) => value && localizeChinese(value);
  return {
    ...details,
    name: resolveText(online?.name) ?? details?.name,
    description: resolveText(online?.description) ?? details?.description?.replace(/…\.\d+/g, '…') ?? resolveText(extra?.spells[spellId]),
    auraDescription: resolveText(online?.auraDescription) ?? details?.auraDescription,
    castRange: details?.castRange ?? (lookup === 'forever' ? foreverRaidCastRange(spellId) : undefined),
    area: lookup === 'forever' ? foreverRaidSpellArea(spellId) : undefined,
    curated: language === 'en-US' ? info?.en : resolveText(chineseSpellText(info?.zh)),
    online,
    pending: online === undefined || (lookup !== null && loaded?.key !== key),
  };
}

export function spellAreaLabel(area: ReturnType<typeof foreverRaidSpellArea>) {
  if (!area) return undefined;
  const radius = formatYards(area.radiusYd);
  return area.coneAngleDeg === undefined
    ? t('auras.areaRadius', { radius })
    : t('auras.areaCone', { radius, angle: area.coneAngleDeg });
}

function rangeText(minimum: number, maximum: number | null) {
  if (maximum === null) return minimum > 0 ? t('auras.rangeAtLeast', { min: formatYards(minimum) }) : t('auras.rangeUnlimited');
  if (maximum === 0) return t('auras.rangeUnavailableForTarget');
  return minimum > 0 ? t('auras.rangeBounds', { min: formatYards(minimum), max: formatYards(maximum) }) : formatYards(maximum);
}

/** The target distance accepted by the spell in the client DB, independent of an effect's footprint. */
export function spellCastRangeLabel(range: CastRange | undefined): string | undefined {
  if (!range) return undefined;
  const [self, , hostileMin, hostileMax, friendlyMin, friendlyMax] = range;
  if (self) return t('auras.castRange', { range: t('auras.rangeSelf') });
  const hostile = rangeText(hostileMin, hostileMax);
  const friendly = rangeText(friendlyMin, friendlyMax);
  const label = hostile === friendly ? hostile : t('auras.rangeByTarget', { hostile, friendly });
  return t('auras.castRange', { range: label });
}

import { useState } from 'react';
import type { FightRow, ForeverRaidInfo, Game, QuickOverview, RunInfo } from '../../api/types';
import { classicRaidData, classicSpellText, isClassicRaidGame } from '../../classicRaidData';
import observedReference from '../../encounterSpellReference.json';
import { foreverRunMaps, foreverSpellInfo } from '../../foreverAssets';
import { foreverDungeonSpells } from '../../foreverDungeonSpells';
import { dustwallowMap, foreverRaidSpells, onyxiaMap } from '../../foreverRaidAssets';
import { foreverRaidCastRange, foreverRaidSpellArea, raidReportSpells } from '../../foreverRaidClientSpells';
import { spellIcon } from '../../icons';
import { locale, localizeChinese, t } from '../../i18n/i18n';
import { chineseSpellText, localizedSpellLabel } from '../../spellLocalization';
import { GameIcon } from '../GameIcon';
import { AuraSpellCard } from '../auras/AuraSpellCard';
import { AuraTip, useAuraTip } from '../auras/AuraTip';
import { classicSpellRange, spellAreaLabel, spellCastRangeLabel } from '../auras/auraSpellDescriptions';

interface MapReference {
  url: string;
  label: string;
  note: string;
  width?: number;
  height?: number;
}

interface Props {
  game: Game['kind'];
  raid?: ForeverRaidInfo['kind'];
  run?: RunInfo | null;
  encounters: (Pick<FightRow, 'encounterId'> & Partial<Pick<FightRow, 'name' | 'difficulty'>>)[];
  overview: QuickOverview;
  onOpenScene?: () => void;
}

type SourceRole = 'boss' | 'summon' | 'encounterNpc' | 'environment';

interface RealmReference {
  encounters: Record<number, {
    name: string;
    sources: { npcId: number; name: string; kind: SourceRole; difficulties: Record<number, number[]> }[];
  }>;
  spells: Record<number, string>;
}

const references = observedReference as Record<'retail' | 'forever', RealmReference>;

interface SpellSource {
  text: string;
  role?: SourceRole;
}

export function RaidAssetsPanel({ game, raid, run, encounters, overview, onOpenScene }: Props) {
  const forever = game === 'forever';
  const realm = forever || game === 'retail' ? game : null;
  const reference = realm ? references[realm] : undefined;
  const classic = classicRaidData(game);
  const nativeRaid = forever && (raid === 'barrowDeeps' || raid === 'hyjalSummit');
  const observed = new Set([
    ...(overview.bossSpellIds ?? []),
    ...overview.timeline.markers.bossCasts.map(({ spellId }) => spellId),
    ...overview.deaths.flatMap(({ killingBlow }) => killingBlow ? [killingBlow.spellId] : []),
  ].filter((id) => id > 0));
  const encounterIds = [...new Set(encounters.map(({ encounterId }) => encounterId))];
  const indexed = forever ? (raid ? foreverRaidSpells(raid, encounterIds) : encounterIds.flatMap(foreverDungeonSpells)) : [];
  const sources = new Map<number, Map<string, SpellSource>>();
  const verified = new Set<number>();
  const encounterNames = new Map(encounters.map(({ encounterId, name }) => [encounterId, name]));
  const addSource = (spellId: number, encounterId: number, npcId: number, name: string, role?: SourceRole) => {
    let forSpell = sources.get(spellId);
    if (!forSpell) {
      forSpell = new Map();
      sources.set(spellId, forSpell);
    }
    const key = `${encounterId}:${npcId}`;
    const encounter = encounterNames.get(encounterId) ?? reference?.encounters[encounterId]?.name;
    const npc = role === 'environment' ? t('raidAssets.environmentSource') : name || t('raidAssets.npcId', { id: npcId });
    const text = encounterIds.length > 1 && encounter ? `${encounter} · ${npc}` : npc;
    forSpell.set(key, { text, role: role ?? forSpell.get(key)?.role });
  };
  for (const { encounterId, difficulty } of encounters) {
    if (forever) {
      for (const { spellId, boss } of raidReportSpells[encounterId] ?? []) {
        verified.add(spellId);
        if (boss) addSource(spellId, encounterId, boss.npcId, locale !== 'en-US' ? localizeChinese(boss.zh) : boss.en, 'boss');
      }
    }
    for (const source of reference?.encounters[encounterId]?.sources ?? []) {
      const spells = difficulty === undefined
        ? Object.values(source.difficulties).flat()
        : [...(source.difficulties[difficulty] ?? []), ...(difficulty === 0 ? [] : source.difficulties[0] ?? [])];
      for (const spellId of spells) {
        verified.add(spellId);
        addSource(spellId, encounterId, source.npcId, source.name, source.kind);
      }
    }
  }
  for (const { encounterId, npcId, name, spellIds } of overview.encounterSpellSources ?? []) {
    for (const spellId of spellIds) {
      observed.add(spellId);
      addSource(spellId, encounterId, npcId, name);
    }
  }
  const clientSpells = encounterIds.flatMap((id) => classic?.encounters[id]?.spellIds ?? []);
  const ids = [...new Set([...observed, ...verified, ...indexed, ...clientSpells])];
  const maps = forever && raid === 'onyxiasLair' ? [
    { url: onyxiaMap, label: t('raidAssets.onyxiaMap'), note: t('raidAssets.mapReference'), width: 1002, height: 668 },
    { url: dustwallowMap, label: t('raidAssets.dustwallowMap'), note: t('raidAssets.mapReference'), width: 1002, height: 668 },
  ] : forever && !nativeRaid && run ? foreverRunMaps(run).map(({ url, zh, en, width, height }) => ({
    url,
    width,
    height,
    label: locale !== 'en-US' ? localizeChinese(zh) : en,
    note: t('raidAssets.mapReference'),
  })) : [];

  const hasScene = nativeRaid || maps.length > 0;
  return (
    <details className="panel panel-pad raid-assets">
      <summary>{t(nativeRaid ? 'raidAssets.nativeTitle' : hasScene ? 'raidAssets.title' : 'raidAssets.spells')}</summary>
      <div className={hasScene ? 'raid-assets-grid' : undefined}>
        {nativeRaid ? (
          <div className="raid-native-scene">
            <button type="button" className="btn btn-accent" onClick={onOpenScene} disabled={!onOpenScene}>{t('raidAssets.openNativeScene')}</button>
            <p className="muted">{t('raidAssets.nativeSceneNote')}</p>
          </div>
        ) : maps.length > 0 && <MapReferenceView maps={maps} />}
        <section aria-label={t('raidAssets.spells')}>
          {hasScene && <h3 className="h2">{t('raidAssets.spells')}</h3>}
          <p className="muted">{t('raidAssets.spellsDescription')}</p>
          {ids.length > 0 ? (
            <ul className="raid-spells">
              {ids.map((id) => <RaidSpellRow key={id} spellId={id}
                loggedName={overview.spells[String(id)]?.name ?? reference?.spells[id] ?? (locale !== 'en-US' ? classic?.spells[id]?.name : undefined)}
                game={game} observed={observed.has(id)} verified={verified.has(id)} sources={[...(sources.get(id)?.values() ?? [])]} />)}
            </ul>
          ) : <p className="muted">{t('raidAssets.noIndexedSpells')}</p>}
        </section>
      </div>
    </details>
  );
}

function RaidSpellRow({ spellId, loggedName, observed, verified, game, sources }: {
  spellId: number; loggedName?: string; observed: boolean; verified: boolean; game: Game['kind']; sources: SpellSource[];
}) {
  const { anchor, handlers, id } = useAuraTip();
  const forever = game === 'forever';
  const info = forever ? foreverSpellInfo(spellId) : undefined;
  const classicSpell = classicRaidData(game)?.spells[spellId];
  const name = localizedSpellLabel(spellId, (locale !== 'en-US' ? chineseSpellText(info?.name) : info?.nameEn) ?? loggedName ?? info?.name,
    forever || game === 'retail' || isClassicRaidGame(game) ? game : null);
  const description = locale !== 'en-US' ? chineseSpellText(info?.zh ?? classicSpellText(game, spellId)) : info?.en;
  const castRange = spellCastRangeLabel(forever ? foreverRaidCastRange(spellId) : classicSpellRange(classicSpell));
  const area = forever ? spellAreaLabel(foreverRaidSpellArea(spellId)) : undefined;
  const sourcesLabel = sources.length > 0 ? t('raidAssets.spellSources', {
    names: sources.map(({ text, role }) => role === 'boss'
      ? t('raidAssets.bossSource', { name: text }) : role === 'summon' ? t('raidAssets.summonSource', { name: text }) : text).join(t('replay.separator')),
  }) : undefined;
  return (
    <li>
      <GameIcon icon={spellIcon(spellId)} name={name} />
      <span>
        <button type="button" className="raid-spell-name" {...handlers}>{name}</button><span className="raid-spell-id num">#{spellId}</span>
        {description && <span className="raid-spell-description">{localizeChinese(description)}</span>}
        {castRange && <span className="raid-spell-description">{castRange}</span>}
        {area && <span className="raid-spell-description">{area}</span>}
        {sourcesLabel && <span className="raid-spell-description">{sourcesLabel}</span>}
      </span>
      {(observed || verified) && <span className="chip chip-set">{t(observed ? 'raidAssets.logged' : 'raidAssets.verifiedInLogs')}</span>}
      {anchor && <AuraTip anchor={anchor} id={id}>
        <AuraSpellCard spellId={spellId} name={name} game={game}>{sourcesLabel && <span>{sourcesLabel}</span>}</AuraSpellCard>
      </AuraTip>}
    </li>
  );
}

function MapReferenceView({ maps }: { maps: MapReference[] }) {
  const [selection, setSelection] = useState(0);
  const map = maps[selection] ?? maps[0];

  return (
    <section className="raid-maps" aria-label={t('raidAssets.maps')}>
      {maps.length > 1 && <div className="raid-map-picker" role="group" aria-label={t('raidAssets.selectMap')}>
        {maps.map(({ url, label }, index) => (
          <button key={url} type="button" className={`pill${map.url === url ? ' on' : ''}`} aria-pressed={map.url === url} onClick={() => setSelection(index)}>{label}</button>
        ))}
      </div>}
      <figure>
        <img src={map.url} alt={map.label} width={map.width} height={map.height} loading="lazy" />
        <figcaption><strong>{map.label}</strong><span className="muted">{map.note}</span></figcaption>
      </figure>
    </section>
  );
}

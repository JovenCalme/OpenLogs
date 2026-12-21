import { Fragment, useId, useState, type MouseEvent } from 'react';
import type { PlayerOverview, PlayerRef, SetupRow } from '../../api/types';
import { IN_DESKTOP_APP } from '../../build';
import { talentLayouts, type TalentLayout } from '../../gameData';
import { t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { TalentTrees } from '../player/overview/TalentTrees';
import { useGameTable } from '../player/overview/useGameTable';
import { classColor } from './players';
import { useRetailBuilds } from './useRetailBuilds';
import { compareRetail, type RetailComparison, type RetailScope } from './retailTalents';

type Layouts = Record<string, TalentLayout> | null | undefined;
type LoggedSetup = SetupRow['setup'] | undefined;

function layoutKey(player: PlayerRef, setup: LoggedSetup): number | null {
  return (setup?.kind === 'logged' ? setup.layoutKey : null) ?? player.specId;
}

function scopeText(scope: RetailScope): string {
  if (scope.kind === 'raid') return t('retailTalentCheck.raid', { difficulty: t(`difficulty.${scope.difficulty}`) });
  const bracket = t(scope.bracket === 'high' ? 'retailTalentCheck.high' : 'retailTalentCheck.standard');
  return t('retailTalentCheck.key', { level: scope.level, bracket });
}

function ReferenceHeading({ id, scope, update }: { id: string; scope: RetailScope; update: ReturnType<typeof useRetailBuilds> }) {
  return (
    <div className="talent-check-head">
      <h3 className="h2" id={id}>{t('talentCheck.title')}</h3>
      <span className="muted">{scopeText(scope)}</span>
      <span className="muted" aria-live="polite">{t(IN_DESKTOP_APP ? `archon.${update.status}` : 'retailTalentCheck.snapshot', { date: update.date })}</span>
      {IN_DESKTOP_APP && update.status !== 'bundled' && (
        <button type="button" className="pill" disabled={update.status === 'updating'} onClick={update.refresh}>
          {t('archon.refresh')}
        </button>
      )}
    </div>
  );
}

function Difference({ points }: { points: number | null }) {
  if (points === null) return <span className="muted">{t('retailTalentCheck.notCompared')}</span>;
  return (
    <span className={points === 0 ? 'talent-check-status talent-check-match' : 'talent-check-status talent-check-different'}>
      {points === 0 ? t('talentCheck.match') : t('talentCheck.points', { count: points })}
    </span>
  );
}

function ReferenceDetails({ comparison, player, specId }: {
  comparison: RetailComparison;
  player: PlayerRef;
  specId: number | null;
}) {
  const [notice, setNotice] = useState('');
  async function copyCode() {
    try {
      await navigator.clipboard.writeText(comparison.code);
      setNotice(t('retailTalentCheck.copied'));
    } catch {
      setNotice(t('retailTalentCheck.copyFailed'));
    }
  }
  async function openSource(event: MouseEvent<HTMLAnchorElement>) {
    if (!IN_DESKTOP_APP) return;
    event.preventDefault();
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(comparison.url);
    } catch {
      setNotice(t('retailTalentCheck.openFailed'));
    }
  }
  return (
    <div className="talent-check-plan-details">
      <div className="talent-check-head">
        <strong>{[localizeSpecName(player.specName), comparison.hero].filter(Boolean).join(' · ')}</strong>
        {comparison.popularity && <span>{t('retailTalentCheck.popularity', { popularity: comparison.popularity })}</span>}
        <Difference points={comparison.points} />
        <a href={comparison.url} onClick={openSource} target="_blank" rel="noreferrer">{t('retailTalentCheck.source')}</a>
      </div>
      {comparison.changes && comparison.changes.length > 0 && (
        <div>
          <h4 className="cap">{t('talentCheck.changes')}</h4>
          <ul className="plain talent-check-changes">
            {comparison.changes.map(({ name, actual, expected }, index) => (
              <li key={index}>{name} <span className={expected > actual ? 'talent-check-add num' : 'talent-check-remove num'}>{actual} → {expected}</span></li>
            ))}
          </ul>
        </div>
      )}
      <div className="talent-check-head retail-talent-code">
        <input className="num" aria-label={t('retailTalentCheck.importCode')} value={comparison.code} readOnly
          onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="pill" onClick={() => void copyCode()}>{t('retailTalentCheck.copyCode')}</button>
        <span className="muted" role="status">{notice}</span>
      </div>
      {comparison.picks.length > 0 && specId !== null && (
        <TalentTrees reference game="retail" talents={comparison.picks} layoutKey={specId} color={classColor(player.classToken)} />
      )}
    </div>
  );
}

export function RetailTalentCheck({ players, rows, layouts, scope }: {
  players: PlayerRef[];
  rows: Map<number, SetupRow>;
  layouts: Layouts;
  scope: RetailScope;
}) {
  const titleId = useId();
  const update = useRetailBuilds(layouts);
  const [expanded, setExpanded] = useState<number | null>(null);
  const members = players.map((player) => {
    const setup = rows.get(player.actorId)?.setup;
    const specId = layoutKey(player, setup);
    const comparison = compareRetail(player, setup, specId === null ? undefined : layouts?.[specId], scope, update.builds);
    return { player, specId, comparison };
  }).sort((a, b) => (b.comparison?.points ?? -1) - (a.comparison?.points ?? -1) || a.player.name.localeCompare(b.player.name));
  return (
    <section className="talent-check" aria-labelledby={titleId}>
      <ReferenceHeading id={titleId} scope={scope} update={update} />
      <div className="talent-check-scroll">
        <table className="talent-check-table">
          <thead>
            <tr>
              <th scope="col">{t('setupTable.player')}</th>
              <th scope="col">{t('talentCheck.specialization')}</th>
              <th scope="col">{t('retailTalentCheck.hero')}</th>
              <th scope="col">{t('retailTalentCheck.difference')}</th>
            </tr>
          </thead>
          <tbody>
            {members.map(({ player, specId, comparison }) => {
              const open = expanded === player.actorId;
              const detailsId = `${titleId}-${player.actorId}`;
              const color = classColor(player.classToken);
              return (
                <Fragment key={player.actorId}>
                  <tr>
                    <th scope="row">
                      {comparison ? (
                        <button type="button" className="setup-name talent-check-player" style={{ color }} aria-expanded={open}
                          aria-controls={open ? detailsId : undefined} onClick={() => setExpanded(open ? null : player.actorId)}>
                          <span aria-hidden="true">{open ? '▾' : '▸'}</span> {player.name}
                        </button>
                      ) : <span style={{ color }}>{player.name}</span>}
                    </th>
                    <td>{localizeSpecName(player.specName) ?? '—'}</td>
                    {comparison ? (
                      <>
                        <td>{comparison.hero}{comparison.popularity && <div className="muted">{t('retailTalentCheck.popularity', { popularity: comparison.popularity })}</div>}</td>
                        <td><Difference points={comparison.points} /></td>
                      </>
                    ) : <td colSpan={2} className="muted">{t('retailTalentCheck.unavailable')}</td>}
                  </tr>
                  {open && comparison && (
                    <tr>
                      <td id={detailsId} colSpan={4} className="talent-check-details">
                        <ReferenceDetails key={comparison.code} comparison={comparison} player={player} specId={specId} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function RetailPlayerTalentReference({ overview, scope }: { overview: PlayerOverview; scope: RetailScope }) {
  const titleId = useId();
  const layouts = useGameTable(talentLayouts, 'retail');
  const update = useRetailBuilds(layouts);
  const { player, setup } = overview;
  const specId = layoutKey(player, setup);
  const comparison = compareRetail(player, setup, specId === null ? undefined : layouts?.[specId], scope, update.builds);
  return (
    <section className="talent-check player-talent-reference" aria-labelledby={titleId}>
      <ReferenceHeading id={titleId} scope={scope} update={update} />
      {comparison ? <ReferenceDetails key={comparison.code} comparison={comparison} player={player} specId={specId} />
        : <p className="muted talent-check-note">{t('retailTalentCheck.unavailable')}</p>}
    </section>
  );
}

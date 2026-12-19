import type { QuickOverview } from '../../api/types';
import { formatEventTimeMs, formatEventTimeTenths } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { reportSpellName, rosterIndex } from '../reports/reportData';

const VISIBLE_BLOODLUST_CASTS = 3;

export function RaidOpeningPanel({ overview }: { overview: QuickOverview }) {
  const { firstHit, bloodlust } = overview.timeline.markers;
  const players = rosterIndex(overview.players);
  const name = (player: number) => players.get(player)?.name ?? t('report.unknownPlayer');

  return <section className="panel panel-pad" aria-labelledby="diagnosis-opening-title">
    <h3 className="h2" id="diagnosis-opening-title">{t('diagnosis.opening')}</h3>
    <ul className="diagnosis-list">
      <li className="diagnosis-fact">
        <span>
          <strong>{t('diagnosis.openingFirstHit')}</strong>
          <span className="diagnosis-row-secondary">{firstHit
            ? t(firstHit.pet ? 'diagnosis.openingOwnerHit' : 'diagnosis.openingHit', {
              player: name(firstHit.player),
              name: reportSpellName(overview.spells, firstHit.spellId),
              target: firstHit.targetName,
            })
            : t('diagnosis.openingNoHit')}</span>
        </span>
        {firstHit && <span className="num" title={formatEventTimeMs(firstHit.t)}>{formatEventTimeTenths(firstHit.t)}</span>}
      </li>
      {bloodlust.length ? bloodlust.slice(0, VISIBLE_BLOODLUST_CASTS).map((cast, i) => <li key={`${cast.t}:${cast.player}:${cast.spellId}`} className="diagnosis-fact">
        <span>
          {i === 0 && <strong>{t('diagnosis.openingLust')}</strong>}
          <span className={i === 0 ? 'diagnosis-row-secondary' : undefined}>{t('diagnosis.openingCast', {
            player: name(cast.player), name: reportSpellName(overview.spells, cast.spellId),
          })}</span>
        </span>
        <span className="num" title={formatEventTimeMs(cast.t)}>{formatEventTimeTenths(cast.t)}</span>
      </li>) : <li className="diagnosis-fact muted">{t('diagnosis.openingNoLust')}</li>}
    </ul>
    {bloodlust.length > VISIBLE_BLOODLUST_CASTS && <p className="muted diagnosis-note">
      {t('diagnosis.openingMoreLust', { count: bloodlust.length - VISIBLE_BLOODLUST_CASTS })}
    </p>}
  </section>;
}

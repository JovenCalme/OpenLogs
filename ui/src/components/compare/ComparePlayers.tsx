import type { ReactNode } from 'react';
import type { ComparedPlayer, PlayerSide } from '../../api/types';
import { formatAmount, formatInteger, formatSignedAmount } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { PlayerName } from '../reports/PlayerName';
import { CompareDelta } from './CompareDelta';

const dash = <span className="dash">—</span>;

/** A figure of one pull, or a dash when the player was not in it. */
function cell(side: PlayerSide | null, value: (side: PlayerSide) => string): ReactNode {
  return side === null ? dash : value(side);
}

function deaths(side: PlayerSide | null): ReactNode {
  if (side === null) return dash;
  return <span className={side.deaths === 0 ? 'cmp-death-zero' : 'cmp-death-count'}>{formatInteger(side.deaths)}</span>;
}

/** DPS of both pulls and their difference, HPS for healers and deaths per pull, in the backend's order. */
export function ComparePlayers({ players, nA, nB }: { players: ComparedPlayer[]; nA: number; nB: number }) {
  const columns = [
    { label: t('compare.dpsOf', { n: nA }), style: 'cmp-side-a' },
    { label: t('compare.dpsOf', { n: nB }), style: 'cmp-side-b' },
    { label: t('compare.dpsDelta'), style: 'cmp-difference' },
    { label: t('compare.hpsOf', { n: nA }), style: 'cmp-side-a cmp-metric-start' },
    { label: t('compare.hpsOf', { n: nB }), style: 'cmp-side-b' },
    { label: t('compare.deathsOf', { n: nA }), style: 'cmp-side-a cmp-metric-start' },
    { label: t('compare.deathsOf', { n: nB }), style: 'cmp-side-b' },
  ];
  return (
    <section className="panel cmp-players" aria-labelledby="cmp-players-title">
      <div className="panel-head">
        <h2 id="cmp-players-title" className="h2">
          {t('compare.players')}
        </h2>
      </div>
      <p className="muted pad">{t('compare.playersNote', { a: nA, b: nB })}</p>
      <table className="ctable rtable cmp-table" aria-labelledby="cmp-players-title" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" className="cap" role="columnheader">{t('report.player')}</th>
            {columns.map(({ label, style }) => (
              <th key={label} scope="col" className={`cap r ${style}`} role="columnheader">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {players.map((row) => {
            // HPS where the player healed in that pull, or is a healer (a druid may switch roles).
            const healer = row.player.role === 'healer';
            const hps = (side: typeof row.a) => (side && (healer || side.hps > 0) ? formatAmount(side.hps) : dash);
            const values = [
              cell(row.a, (side) => formatAmount(side.dps)),
              cell(row.b, (side) => formatAmount(side.dps)),
              <CompareDelta text={row.dpsDelta === null ? '—' : formatSignedAmount(row.dpsDelta)} change={row.dpsDelta} preferred="higher" />,
              hps(row.a),
              hps(row.b),
              deaths(row.a),
              deaths(row.b),
            ];
            return (
              <tr key={`${row.player.name}-${row.a?.actorId}-${row.b?.actorId}`} role="row">
                <th scope="row" role="rowheader">
                  <PlayerName player={row.player} />
                </th>
                {columns.map(({ label, style }, index) => (
                  <td className={`r num ${style}`} key={label} role="cell" data-label={label}>{values[index]}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

import { useEffect, useId, useState } from 'react';
import { api } from '../../api/client';
import type { MeterData, MeterEntry, PlayerRef, QuickOverview, ReportFilter } from '../../api/types';
import { formatAmount, formatEventTimeTenths, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { useApp } from '../../store';
import { sortedRoster } from '../overview/players';
import { PlayerName } from '../reports/PlayerName';
import { hitName, reportSpellName } from '../reports/reportData';

type Props = { logId: string; fightIndex: number; overview: QuickOverview };
type Meters = { damage: MeterData | null; taken: MeterData | null };
type HealingSource = Extract<MeterEntry, { kind: 'unit' }>;

const WHOLE: ReportFilter = { startMs: null, endMs: null, attribution: 'reattributed', includeOverkill: false, deathCutoff: null };
const SOURCE_LIMIT = 5;

export function MemberEvidencePanel(props: Props) {
  return <MemberEvidence key={JSON.stringify([props.logId, props.fightIndex])} {...props} />;
}

function MemberEvidence({ logId, fightIndex, overview }: Props) {
  const id = useId();
  const roster = sortedRoster(overview);
  const [member, setMember] = useState<number | null>(null);
  const [viewed, setViewed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [meters, setMeters] = useState<Meters>();
  const [received, setReceived] = useState<{ player: number; meter: MeterData | null }>();
  const openDeathRecap = useApp(s => s.openDeathRecap);
  const player = roster.find(p => p.actorId === (member ?? overview.deaths[0]?.player)) ?? roster[0];
  const playerId = player?.actorId;

  useEffect(() => {
    if (!viewed) return;
    let active = true;
    void Promise.allSettled([
      api.replayMeter(logId, fightIndex, WHOLE, 'damageDone', null),
      api.replayMeter(logId, fightIndex, WHOLE, 'damageTaken', null),
    ]).then(([damage, taken]) => {
      if (!active) return;
      setMeters({ damage: damage.status === 'fulfilled' ? damage.value ?? null : null,
        taken: taken.status === 'fulfilled' ? taken.value ?? null : null });
    });
    return () => { active = false; };
  }, [viewed, logId, fightIndex, retry]);

  useEffect(() => {
    if (!viewed || playerId === undefined) return;
    let active = true;
    void Promise.resolve().then(() => api.replayMeter(logId, fightIndex, WHOLE, 'healingReceived', playerId)).then(meter => {
      if (active) setReceived({ player: playerId, meter: meter ?? null });
    }, () => {
      if (active) setReceived({ player: playerId, meter: null });
    });
    return () => { active = false; };
  }, [viewed, logId, fightIndex, playerId, retry]);

  if (!player) return null;
  const healing = received?.player === player.actorId ? received.meter : undefined;
  const damageValue = meterAmount(meters?.damage, player.actorId);
  const takenValue = meterAmount(meters?.taken, player.actorId);
  const receivedValue = meterAmount(healing, player.actorId);
  const sources = healing?.breakdown.filter((entry): entry is HealingSource => entry.kind === 'unit') ?? [];
  const self = sources.find(entry => entry.actorId === player.actorId)?.amount ?? 0;
  const deaths = overview.deaths.filter(death => death.player === player.actorId);
  const failed = meters?.damage === null || meters?.taken === null || healing === null;

  return <details className="panel panel-pad diagnosis-member-evidence" onToggle={event => { if (event.currentTarget.open) setViewed(true); }}>
    <summary className="h2">{t('diagnosis.memberEvidence')}</summary>
    <div className="diagnosis-performance-nav diagnosis-ranking-controls">
      <label htmlFor={id}><span>{t('diagnosis.member')}</span>
        <select id={id} value={player.actorId} onChange={event => setMember(Number(event.currentTarget.value))}>
          {roster.map(p => <option key={p.actorId} value={p.actorId}>{p.name} · {p.role ? t(`player.role.${p.role}`) : t('role.unknown')}</option>)}
        </select>
      </label>
    </div>
    <div className="diagnosis-member-identity"><PlayerName player={player} showRole /></div>
    <p className="muted diagnosis-note">{t('diagnosis.memberEvidenceNote')}</p>
    {viewed && (!meters || healing === undefined) && <p className="muted" role="status">{t('diagnosis.loadingPerformance')}</p>}
    {failed && <p role="status" className="muted">{t('diagnosis.performanceUnavailable')}{' '}
      <button type="button" className="btn" onClick={() => { setMeters(undefined); setReceived(undefined); setRetry(n => n + 1); }}>{t('diagnosis.retry')}</button>
    </p>}
    <dl className="diagnosis-totals diagnosis-member-chart">
      <MemberStat label={t('tabs.damageDone')} value={damageValue} shareOf={totalOf(meters?.damage)} />
      <MemberStat label={t('diagnosis.damageReceived')} value={takenValue} shareOf={totalOf(meters?.taken)} />
      <MemberStat label={t('diagnosis.healingReceived')} value={receivedValue} shareOf={totalOf(healing)} />
      <MemberStat label={t('diagnosis.memberSelfHealing')} value={receivedValue === null ? null : self} />
      <MemberStat label={t('diagnosis.memberExternalHealing')} value={receivedValue === null ? null : receivedValue - self} />
      <div><dt>{t('diagnosis.memberDeathMarkers')}</dt><dd>{deaths.length}</dd></div>
    </dl>
    <div className="diagnosis-grid">
      {sources.length > 0 && <div>
        <strong>{t('diagnosis.memberHealingSources')}</strong>
        {sourceList(sources.slice(0, SOURCE_LIMIT), roster, healing?.units)}
        {sources.length > SOURCE_LIMIT && <details key={player.actorId} className="diagnosis-method">
          <summary>{t('replay.meterMore', { count: sources.length - SOURCE_LIMIT })}</summary>
          {sourceList(sources.slice(SOURCE_LIMIT), roster, healing?.units)}
        </details>}
      </div>}
      {deaths.length > 0 && <div>
        <strong>{t('diagnosis.deathOrder')}</strong>
        <ul className="diagnosis-list">
          {deaths.map(death => <li key={death.t}>
            <button type="button" className="diagnosis-row" onClick={() => void openDeathRecap(player.actorId, death.t)}>
              <span className="num">{formatEventTimeTenths(death.t)}</span>
              <span>{death.killingBlow ? hitName(death.killingBlow, id => reportSpellName(overview.spells, id)) : t('diagnosis.noKillingBlow')}</span>
            </button>
          </li>)}
        </ul>
      </div>}
    </div>
  </details>;
}

function meterAmount(data: MeterData | null | undefined, player: number): number | null {
  return data ? data.rows.find(row => row.player === player)?.amount ?? 0 : null;
}

function totalOf(data: MeterData | null | undefined): number | undefined {
  return data?.rows.reduce((sum, row) => sum + row.amount, 0);
}

function sourceList(sources: HealingSource[], roster: PlayerRef[], units?: MeterData['units']) {
  return <ul className="diagnosis-list">{sources.map(source => {
    const healer = roster.find(p => p.actorId === source.actorId);
    return <li className="diagnosis-fact" key={source.actorId}>
      {healer ? <PlayerName player={healer} size={18} showRole /> : <span>{units?.[String(source.actorId)] ?? t('targets.unknown')}</span>}
      <span className="num">{formatAmount(source.amount)}</span>
    </li>;
  })}</ul>;
}

function MemberStat({ label, value, shareOf }: { label: string; value: number | null; shareOf?: number }) {
  return <div>
    <dt>{label}</dt>
    <dd>{value === null ? '—' : formatAmount(value)}</dd>
    {value !== null && !!shareOf && <span className="diagnosis-row-secondary">{t('diagnosis.raidShare', { value: formatPercent(value * 100 / shareOf) })}</span>}
  </div>;
}

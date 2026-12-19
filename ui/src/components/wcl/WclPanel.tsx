import { useEffect, useRef, useState } from 'react';
import { parseWclRef, readWclDefaultSite, sites, wcl, type WclEvent, type WclFight, type WclRef, type WclReport } from '../../api/wcl';
import { formatDateTime, formatDuration, formatInteger } from '../../i18n/format';
import { copy, errorText } from './wclText';
import './wcl.css';

interface Props {
  initial: WclRef | null;
  onSettings: () => void;
  onOpened: (ref: WclRef, report: WclReport) => void;
}

function reportUrl(ref: WclRef): string {
  const selection = ref.fight === undefined ? '' : `#fight=${ref.fight}`;
  return `https://${sites[ref.site]}/reports/${ref.code}${selection}`;
}

export function WclPanel({ initial, onSettings, onOpened }: Props) {
  const [input, setInput] = useState(initial ? reportUrl(initial) : '');
  const [report, setReport] = useState<WclReport | null>(null);
  const [target, setTarget] = useState<WclRef | null>(null);
  const [selected, setSelected] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const request = useRef(0);
  // The panel is keyed by the selection in the recent list.
  const notify = useRef(onOpened);
  useEffect(() => { notify.current = onOpened; }, [onOpened]);

  async function load(ref?: WclRef) {
    const generation = ++request.current;
    setBusy(true);
    setError('');
    try {
      const requested = ref ?? parseWclRef(input, readWclDefaultSite());
      const next = await wcl.report(requested);
      if (generation !== request.current) return;
      const id = requested.fight === 'last' ? next.fights.at(-1)?.id : requested.fight;
      const present = id !== undefined && next.fights.some((fight) => fight.id === id);
      const opened = { ...requested, fight: present ? id : undefined };
      setReport(next);
      setTarget(opened);
      setSelected(opened.fight);
      setVersion((current) => current + 1);
      if (id !== undefined && !present) setError(errorText('fight'));
      notify.current(opened, next);
    } catch (reason) {
      if (generation === request.current) setError(errorText(reason));
    } finally {
      if (generation === request.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (initial) void load(initial);
    return () => { request.current += 1; };
    // The initial request belongs to this mount, not to text field edits.
  }, [initial]);

  const fight = report?.fights.find((row) => row.id === selected);
  return <>
    <section className="panel panel-pad" aria-label="Warcraft Logs">
      <h1 className="h2">Warcraft Logs</h1>
      <form className="wcl-actions" onSubmit={(event) => { event.preventDefault(); void load(); }}>
        <label>{copy('Report link or code', '战报链接或报告代码')}{' '}
          <input type="text" value={input} maxLength={1024} onChange={(event) => setInput(event.target.value)} />
        </label>{' '}
        <button className="btn btn-accent" type="submit" disabled={!input.trim() || busy}>{copy('Read report', '读取战报')}</button>{' '}
        <button className="btn" type="button" onClick={onSettings}>{copy('API settings', 'API 设置')}</button>
      </form>
      {busy && <p role="status">{copy('Reading report…', '正在读取战报…')}</p>}
      {error && <p className="warning" role="alert">{error}</p>}
    </section>
    {report && target && <section className="panel panel-pad" aria-label={report.title || report.code}>
      <h2 className="h2">{report.title || report.code}</h2>
      <p className="muted">{[report.zone?.name, formatDateTime(report.startTime)].filter(Boolean).join(' · ')}</p>
      <div className="wcl-actions">
        <label>{copy('Fight', '选择战斗')}{' '}
          <select value={selected ?? ''} onChange={(event) => {
            const id = Number(event.target.value) || undefined;
            const updated = { ...target, fight: id };
            setSelected(id);
            setTarget(updated);
            notify.current(updated, report);
          }}>
            <option value="">{copy('Choose a fight', '选择要读取的战斗')}</option>
            {report.fights.map((row) => <option value={row.id} key={row.id}>
              #{row.id} · {row.name} · {formatDuration(row.endTime - row.startTime)}
              {row.kill === true ? copy(' · Kill', ' · 击杀') : ''}
            </option>)}
          </select>
        </label>{' '}
        <button className="btn" type="button" disabled={busy} onClick={() => void load(target)}>{copy('Refresh report', '刷新战报')}</button>
      </div>
      {fight && <FightEvents key={`${version}:${fight.id}`} report={report} fight={fight} target={target} />}
    </section>}
  </>;
}

function FightEvents({ report, fight, target }: { report: WclReport; fight: WclFight; target: WclRef }) {
  const [page, setPage] = useState<{ start: number; events: WclEvent[]; next: number | null } | null>(null);
  const [starts, setStarts] = useState([fight.startTime]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const start = starts.at(-1) ?? fight.startTime;
  const events = page?.start === start ? page.events : [];
  const cursor = page?.start === start ? page.next : null;
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError('');
    void wcl.events(target, report, fight, start).then((result) => {
      if (!active) return;
      setPage({ start, events: result.data, next: result.nextPageTimestamp });
    }).catch((reason) => {
      if (active) setError(errorText(reason));
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [target, report, fight, start, retry]);

  const actors = new Map(report.masterData?.actors?.map(({ id, name }) => [id, name]));
  const spells = new Map(report.masterData?.abilities?.map(({ gameID, name }) => [gameID, name]));
  const resolve = (id: number | undefined, names: Map<number, string>) => id === undefined ? '—' : names.get(id) ?? `#${id}`;
  return <div>
    <h3>{copy('Combat events', '战斗事件')}</h3>
    <p className="muted">{copy('Times are relative to the pull. Event amounts are as reported by WCL.', '时间从开战起算，数值按 WCL 事件原样显示。')}</p>
    {busy && <p role="status">{copy('Reading events…', '正在读取事件…')}</p>}
    {error && <p className="warning" role="alert">{error}{' '}
      <button type="button" className="btn" onClick={() => setRetry((value) => value + 1)}>{copy('Retry', '重试')}</button>
    </p>}
    {events.length > 0 && <div className="wcl-event-table" tabIndex={0} aria-label={copy('Event table', '事件表')}>
      <table>
        <thead><tr>{[
          copy('Time', '时间'), copy('Event', '事件'), copy('Source', '来源'),
          copy('Target', '目标'), copy('Ability', '技能'), copy('Amount', '数值'),
        ].map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>{events.map((event, i) => <tr key={i}>
          <td>{formatDuration(event.timestamp - fight.startTime)}</td>
          <td>{event.type}</td>
          <td>{resolve(event.sourceID, actors)}</td>
          <td>{resolve(event.targetID, actors)}</td>
          <td>{resolve(event.abilityGameID, spells)}</td>
          <td>{typeof event.amount === 'number' ? formatInteger(event.amount) : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {!busy && !error && events.length === 0 && <p>{copy('No events returned for this fight.', 'WCL 未返回这场战斗的事件。')}</p>}
    <button className="btn" type="button" disabled={busy || starts.length < 2}
      onClick={() => setStarts((list) => list.slice(0, -1))}>{copy('Previous page', '上一页')}</button>{' '}
    <span>{copy('Page', '页码')} {starts.length}</span>{' '}
    <button className="btn" type="button" disabled={busy || !!error || cursor === null} onClick={() => {
      if (cursor !== null) setStarts((list) => [...list, cursor]);
    }}>{copy('Next page', '下一页')}</button>
  </div>;
}

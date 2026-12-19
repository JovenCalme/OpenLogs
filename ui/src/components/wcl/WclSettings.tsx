import { useEffect, useState } from 'react';
import { readWclDefaultSite, saveWclDefaultSite, sites, wcl, type WclSite } from '../../api/wcl';
import { copy, errorText } from './wclText';
import './wcl.css';

export function WclSettings() {
  const [site, setSite] = useState(readWclDefaultSite);
  const [connected, setConnected] = useState(false);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    void wcl.configured().then((active) => {
      if (mounted) setConnected(active);
    }).catch((reason) => {
      if (mounted) setError(errorText(reason));
    });
    return () => { mounted = false; };
  }, []);

  async function configure(disconnect = false) {
    setBusy(true);
    setError('');
    try {
      if (disconnect) await wcl.disconnect();
      else await wcl.connect(site, id.trim(), secret.trim());
      setConnected(!disconnect);
      setId('');
      setSecret('');
    } catch (reason) {
      if (reason !== 'cancelled') setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  }

  return <form aria-labelledby="wcl-settings-title" onSubmit={(event) => { event.preventDefault(); void configure(); }}>
    <h3 id="wcl-settings-title" className="cap settings-label">{copy('Warcraft Logs API', 'Warcraft Logs API 设置')}</h3>
    <p className="settings-note">{copy('Links choose the API site automatically. Credentials are kept in memory until OpenLogs closes.', '战报链接会自动选择 API 站点。凭据仅保留在当前运行会话中。')}</p>
    <div className="wcl-fields">
      <label>{copy('Default site for report codes', '战报代码的默认站点')}{' '}
        <select value={site} disabled={busy} onChange={(event) => {
          const selected = event.target.value as WclSite;
          setSite(selected);
          saveWclDefaultSite(selected);
        }}>
          {Object.entries(sites).map(([key, host]) => <option key={key} value={key}>{host}</option>)}
        </select>
      </label>
      <label>Client ID{' '}<input value={id} disabled={busy} maxLength={256} autoComplete="off" onChange={(event) => setId(event.target.value)} /></label>
      <label>Client Secret{' '}<input type="password" value={secret} disabled={busy} maxLength={1024} autoComplete="off" onChange={(event) => setSecret(event.target.value)} /></label>
      <div className="wcl-actions">
        <button className="btn btn-accent" type="submit" disabled={busy || !id.trim() || !secret.trim()}>
          {busy ? copy('Connecting…', '正在连接…') : copy('Test and connect', '测试并连接')}
        </button>
        {connected && <button className="btn" type="button" disabled={busy} onClick={() => void configure(true)}>
          {copy('Disconnect', '断开连接')}
        </button>}
      </div>
      {connected && <p role="status">{copy('Connected', '已连接')}</p>}
      {error && <p role="alert" className="warning">{error}</p>}
    </div>
  </form>;
}

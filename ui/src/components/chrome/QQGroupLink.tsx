import { type MouseEvent, useState } from 'react';
import { IN_DESKTOP_APP } from '../../build';
import { t } from '../../i18n/i18n';

const GROUP_NUMBER = '1033067960';
const GROUP_URL = 'https://qm.qq.com/q/CoVqXeqqVq';

export function QQGroupLink() {
  const [notice, setNotice] = useState('');

  async function openInvite(event: MouseEvent<HTMLAnchorElement>) {
    if (!IN_DESKTOP_APP) return;
    event.preventDefault();
    setNotice('');
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(GROUP_URL);
    } catch {
      setNotice(t('start.qqGroupSearch', { number: GROUP_NUMBER }));
    }
  }

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(GROUP_NUMBER);
      setNotice(t('start.qqGroupCopied'));
    } catch {
      setNotice(t('start.qqGroupSearch', { number: GROUP_NUMBER }));
    }
  }

  return (
    <div className="start-qq-group">
      <a className="start-qq-join" href={GROUP_URL} target="_blank" rel="noreferrer"
        onClick={openInvite} aria-label={t('start.qqGroupJoinNamed', { number: GROUP_NUMBER })}>
        {/* QQ mark from Simple Icons (CC0). */}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673c.54.065 2.103-2.472 2.103-2.472c0 1.469.756 3.387 2.394 4.771c-.612.188-1.363.479-1.845.835c-.434.32-.379.646-.301.778c.343.578 5.883.369 7.482.189c1.6.18 7.14.389 7.483-.189c.078-.132.132-.458-.301-.778c-.483-.356-1.233-.646-1.846-.836c1.637-1.384 2.393-3.302 2.393-4.771c0 0 1.563 2.537 2.103 2.472c.251-.03.581-1.39-.438-4.673" />
        </svg>
        {t('start.qqGroupJoin')}
      </a>
      <button className="start-qq-number num" type="button" onClick={copyNumber}
        aria-label={t('start.qqGroupCopy', { number: GROUP_NUMBER })} title={t('start.qqGroupCopy', { number: GROUP_NUMBER })}>
        {GROUP_NUMBER}
      </button>
      <span className="start-qq-notice" role="status">{notice}</span>
    </div>
  );
}

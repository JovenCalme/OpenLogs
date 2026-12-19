import { APP_VERSION } from '../../build';
import { EDITION_AUTHOR, EDITION_NAME } from '../../edition';
import { t } from '../../i18n/i18n';

export function EditionCredit() {
  return (
    <div className="edition-credit">
      <div className="edition-signature">
        <span className="edition-tagline">{t('app.tagline')}</span>
        <strong className="edition-author" lang="zh-CN">{EDITION_AUTHOR}</strong>
      </div>
      <strong className="edition-name" lang="zh-CN">
        {EDITION_NAME}{' '}
        <span className="edition-version">{APP_VERSION}</span>
      </strong>
    </div>
  );
}

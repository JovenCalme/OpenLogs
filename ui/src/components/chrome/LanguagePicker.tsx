import { useState, useSyncExternalStore } from 'react';
import { currentSpellNameGame } from '../../currentGame';
import { languages, type Locale, locale, setLocale, subscribeLocale, t } from '../../i18n/i18n';
import { loadLocalizedSpellNames } from '../../spellLocalization';

export function LanguagePicker() {
  const active = useSyncExternalStore(subscribeLocale, () => locale);

  const [pending, setPending] = useState<Locale | null>(null);
  async function change(next: Locale) {
    setPending(next);
    try {
      await loadLocalizedSpellNames(currentSpellNameGame(), next);
    } finally {
      setPending(null);
      setLocale(next);
    }
  }

  return (
    <label className="theme-picker language-picker" title={t('settings.language')}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <ellipse cx="12" cy="12" rx="4.5" ry="10" />
        <path d="M2 12h20" />
      </svg>
      <select aria-label={t('settings.language')} value={pending ?? active} disabled={pending !== null}
        onChange={event => void change(event.currentTarget.value as Locale)}>
        {Object.entries(languages).map(([value, name]) => <option key={value} value={value} lang={value}>{name}</option>)}
      </select>
    </label>
  );
}

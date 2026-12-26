import { useState } from 'react';
import { t } from '../../i18n/i18n';
import { readStored, writeStored } from '../../storage';
import { recapDefaults, recapSeconds } from './recapModel';

export function useRecapWindow(kind: keyof typeof recapDefaults) {
  const key = `recap.${kind}Seconds`;
  const [seconds, setSeconds] = useState(() => {
    const stored = Number(readStored(key));
    return recapSeconds.includes(stored) ? stored : recapDefaults[kind];
  });
  return {
    seconds,
    label: t(kind === 'hp' ? 'recap.hpWindow' : 'recap.eventsWindow'),
    onChange(value: number) {
      setSeconds(value);
      writeStored(key, String(value));
    },
  };
}

export function RecapWindow({ seconds, label, onChange }: ReturnType<typeof useRecapWindow>) {
  return (
    <select className="recap-window" aria-label={label} value={seconds} onChange={e => onChange(Number(e.currentTarget.value))}>
      {recapSeconds.map(value => <option key={value} value={value}>{t('recap.lastSeconds', { seconds: value })}</option>)}
    </select>
  );
}

import { useEffect, useState } from 'react';
import { locale } from '../i18n/i18n';

interface SpellIndex {
  spells: Record<number, string>;
  entries: Record<number, number>;
}

const files = new Map<string, Promise<unknown>>();

// Load only the active client's tables, on first hover. A missing optional
// file leaves the logged facts visible and can be retried on the next hover.
export function useHoverData<T>(game: string | null, prefix: string) {
  const file = locale === 'zh-CN' && (game === 'retail' || game === 'forever') ? prefix + game : null;
  const [result, setResult] = useState<{ file: string; data: T }>();
  useEffect(() => {
    if (!file) return;
    let active = true;
    let request = files.get(file);
    if (!request) {
      request = fetch(import.meta.env.BASE_URL + 'hover-data/' + file + '.json').then(response => {
        if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(response.statusText);
        return response.json();
      });
      files.set(file, request);
      void request.catch(() => files.delete(file));
    }
    void request.then(data => {
      if (active) setResult({ file, data: data as T });
    }, () => {});
    return () => { active = false; };
  }, [file]);
  return result?.file === file ? result.data : undefined;
}

export const useHoverSpells = (game: string | null) => useHoverData<SpellIndex>(game, '');

import { useEffect, useState } from 'react';

/** Undefined while a hover waits for a response. Null when offline or the lookup fails. */
export function createTooltipHook<Subject, Result>(decode: (data: unknown, subject: Subject) => Result | null) {
  const requests = new Map<string, Promise<Result>>();

  function requestTooltip(url: string, subject: Subject) {
    const cached = requests.get(url);
    if (cached) return cached;
    const request = fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(4000) })
      .then(async response => {
        if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('Tooltip unavailable');
        const result = decode(await response.json(), subject);
        if (result === null) throw new Error('Invalid tooltip');
        return result;
      });
    if (requests.size >= 256) requests.delete(requests.keys().next().value!);
    requests.set(url, request);
    void request.catch(() => { if (requests.get(url) === request) requests.delete(url); });
    return request;
  }

  return function useTooltip(url: string | null, subject: Subject): Result | null | undefined {
    const [loaded, setLoaded] = useState<{ url: string; result: Result | null }>();
    useEffect(() => {
      if (!url) return;
      let active = true;
      const timer = setTimeout(() => {
        void requestTooltip(url, subject).catch(() => null).then(result => {
          if (active) setLoaded({ url, result });
        });
      }, requests.has(url) ? 0 : 120);
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }, [url, subject]);
    return url === null ? null : loaded?.url === url ? loaded.result : undefined;
  };
}

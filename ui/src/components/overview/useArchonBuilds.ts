import { useEffect, useSyncExternalStore } from 'react';
import { IN_DESKTOP_APP, SOURCE_URL } from '../../build';
import type { TalentLayout } from '../../gameData';
import { validateSnapshot, type ArchonSnapshot } from './archonData';
import bundled from './foreverBuilds.json';

const repo = SOURCE_URL.replace('https://github.com/', '');
const HOUR = 3_600_000;
const MAX_BYTES = 512 * 1024;

type Layouts = Record<string, TalentLayout>;
type Status = 'bundled' | 'updating' | 'updated' | 'failed';

export function createArchonHook<S extends { date: string }>(
  file: string, CACHE_KEY: string, bundled: S,
  validate: (input: unknown, catalog: S, layouts: Layouts) => S,
) {
  const ARCHON_URL = `https://raw.githubusercontent.com/${repo}/archon-data/${file}`;
  const API_URL = `https://api.github.com/repos/${repo}/contents/${file}?ref=archon-data`;
  type State = { snapshot: S; status: Status; checkedAt: number };
  let state: State = { snapshot: bundled, status: 'bundled', checkedAt: 0 };
  let retryAt = 0;
  let initialized = false;
  const listeners = new Set<() => void>();

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function publish(next: State) {
    state = next;
    listeners.forEach(listener => listener());
  }

  function restore(layouts: Layouts) {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw || raw.length > MAX_BYTES) return;
      const { snapshot, checkedAt } = JSON.parse(raw);
      if (Number.isSafeInteger(checkedAt) && checkedAt > 0 && checkedAt <= Date.now() && snapshot.date <= new Date(checkedAt + 86_400_000).toISOString().slice(0, 10)) {
        publish({ snapshot: validate(snapshot, bundled, layouts), checkedAt, status: 'updated' });
      }
    } catch {
      // Invalid or inaccessible storage leaves the bundled snapshot in place.
    }
  }

  async function download(url: string, layouts: Layouts) {
    const response = await fetch(url, {
      cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      headers: { Accept: url === API_URL ? 'application/vnd.github.raw+json' : 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('GitHub unavailable');
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error('Oversized talent snapshot');
    const snapshot = validate(JSON.parse(text), state.snapshot, layouts);
    if (snapshot.date > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) throw new Error('Future snapshot');
    return snapshot;
  }

  async function check(layouts: Layouts, force = false) {
    if (!initialized) {
      initialized = true;
      restore(layouts);
    }
    if (state.status === 'updating') return;
    if (!force && (Date.now() < retryAt || Date.now() - state.checkedAt < 24 * HOUR)) return;
    publish({ ...state, status: 'updating' });
    try {
      const snapshot = await download(ARCHON_URL, layouts).catch(() => download(API_URL, layouts));
      const checkedAt = Date.now();
      retryAt = 0;
      publish({ snapshot, checkedAt, status: 'updated' });
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ snapshot, checkedAt }));
      } catch {
        // Private mode and storage limits do not prevent in-memory updates.
      }
    } catch {
      retryAt = Date.now() + HOUR;
      publish({ ...state, status: 'failed' });
    }
  }

  const getState = () => state;

  return function useSnapshot(layouts: Layouts | null | undefined) {
    const current = useSyncExternalStore(subscribe, getState, getState);
    useEffect(() => {
      if (!IN_DESKTOP_APP || !layouts) return;
      void check(layouts);
      const timer = window.setInterval(() => void check(layouts), HOUR);
      return () => window.clearInterval(timer);
    }, [layouts]);
    return {
      snapshot: current.snapshot, date: current.snapshot.date, status: current.status,
      refresh: () => { if (IN_DESKTOP_APP && layouts) void check(layouts, true); },
    };
  }
}

const useForeverSnapshot = createArchonHook<ArchonSnapshot>(
  'foreverBuilds.json', 'openlogs.archon.github.v1', bundled, validateSnapshot,
);

export function useArchonBuilds(layouts: Layouts | null | undefined) {
  const { snapshot, ...update } = useForeverSnapshot(layouts);
  return { ...update, builds: snapshot.builds };
}

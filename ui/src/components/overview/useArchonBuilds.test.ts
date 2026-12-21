import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { layoutFor } from '../../test/foreverTalentFixture';
import bundled from './foreverBuilds.json';

const desktop = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../build', async importOriginal => ({
  ...(await importOriginal<typeof import('../../build')>()),
  get IN_DESKTOP_APP() { return desktop.enabled; },
}));

const rawUrl = 'https://raw.githubusercontent.com/JovenCalme/OpenLogs/archon-data/foreverBuilds.json';
const apiUrl = 'https://api.github.com/repos/JovenCalme/OpenLogs/contents/foreverBuilds.json?ref=archon-data';
const cacheKey = 'openlogs.archon.github.v1';
const layouts = Object.fromEntries([...new Set(bundled.builds.map(build => build.classId))].map(id => [id, layoutFor(id)]));
const hour = 60 * 60_000;
const bundledDay = Date.parse(bundled.date);
const dayAfter = (days: number) => new Date(bundledDay + days * 24 * hour).toISOString().slice(0, 10);
const downloaded = structuredClone(bundled);
downloaded.date = dayAfter(1);
const newestPopularity = downloaded.builds[0].plans[0].popularity === '100.0%' ? '99.9%' : '100.0%';
downloaded.builds[0].plans[0].popularity = newestPopularity;
const newer = { ...downloaded, date: dayAfter(2) };
const fetchData = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(bundledDay + 84 * hour));
  desktop.enabled = true;
  vi.stubGlobal('fetch', fetchData.mockReset());
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

async function loadHook() {
  return (await import('./useArchonBuilds')).useArchonBuilds;
}

function cache(snapshot: unknown, ageHours: number) {
  const entry = { snapshot, checkedAt: Date.now() - ageHours * hour };
  localStorage.setItem(cacheKey, JSON.stringify(entry));
  return entry;
}

describe('Archon snapshot updates', () => {
  it('shares one request across views, then updates both and persists the validated snapshot', async () => {
    let resolve!: (response: Response) => void;
    fetchData.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const useArchonBuilds = await loadHook();
    const raid = renderHook(() => useArchonBuilds(layouts));
    const player = renderHook(() => useArchonBuilds(layouts));

    expect(raid.result.current.builds).toEqual(bundled.builds);
    expect(raid.result.current.status).toBe('updating');
    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(fetchData.mock.calls[0][0]).toBe(rawUrl);

    await act(async () => resolve(Response.json(downloaded)));
    expect(raid.result.current.status).toBe('updated');
    expect(player.result.current.date).toBe(downloaded.date);
    expect(player.result.current.builds[0].plans[0].popularity).toBe(newestPopularity);
    expect(JSON.parse(localStorage.getItem(cacheKey)!)).toMatchObject({ snapshot: downloaded, checkedAt: Date.now() });
  });

  it('loads a fresh validated cache without fetching', async () => {
    cache(downloaded, 23);
    const useArchonBuilds = await loadHook();
    const view = renderHook(() => useArchonBuilds(layouts));
    expect(view.result.current.date).toBe(downloaded.date);
    expect(fetchData).not.toHaveBeenCalled();
  });

  it('revalidates an expired cache and obtains the snapshot from the GitHub API when raw data is unavailable', async () => {
    cache(downloaded, 25);
    fetchData.mockRejectedValueOnce(new Error('raw endpoint unavailable'))
      .mockResolvedValueOnce(Response.json(newer));
    const useArchonBuilds = await loadHook();
    const view = renderHook(() => useArchonBuilds(layouts));
    expect(view.result.current.date).toBe(downloaded.date);
    await waitFor(() => expect(view.result.current.date).toBe(newer.date));
    expect(fetchData.mock.calls.map(call => call[0])).toEqual([rawUrl, apiUrl]);
  });

  it('keeps the last good snapshot on malformed data and rollback, and allows a manual retry during cooldown', async () => {
    const prior = cache(downloaded, 25);
    fetchData.mockResolvedValueOnce(Response.json({ ...newer, builds: newer.builds.slice(1) }))
      .mockResolvedValueOnce(Response.json(bundled));
    const useArchonBuilds = await loadHook();
    const firstView = renderHook(() => useArchonBuilds(layouts));
    await waitFor(() => expect(firstView.result.current.status).toBe('failed'));
    expect(firstView.result.current.date).toBe(downloaded.date);
    expect(JSON.parse(localStorage.getItem(cacheKey)!)).toEqual(prior);
    firstView.unmount();

    fetchData.mockResolvedValueOnce(Response.json(newer));
    const nextView = renderHook(() => useArchonBuilds(layouts));
    expect(fetchData).toHaveBeenCalledTimes(2);
    act(() => nextView.result.current.refresh());
    await waitFor(() => expect(nextView.result.current.status).toBe('updated'));
    expect(nextView.result.current.date).toBe(newer.date);
    expect(fetchData).toHaveBeenCalledTimes(3);
  });

  it('uses the bundled snapshot when offline', async () => {
    fetchData.mockRejectedValue(new Error('offline'));
    const useArchonBuilds = await loadHook();
    const view = renderHook(() => useArchonBuilds(layouts));
    await waitFor(() => expect(view.result.current.status).toBe('failed'));
    expect(view.result.current.date).toBe(bundled.date);
    expect(view.result.current.builds).toEqual(bundled.builds);
    expect(localStorage.getItem(cacheKey)).toBeNull();
  });

  it('waits for the talent layouts before starting automatic validation', async () => {
    fetchData.mockResolvedValueOnce(Response.json(downloaded));
    const useArchonBuilds = await loadHook();
    const view = renderHook(
      ({ loaded }: { loaded: boolean }) => useArchonBuilds(loaded ? layouts : undefined),
      { initialProps: { loaded: false } },
    );
    expect(view.result.current.status).toBe('bundled');
    expect(fetchData).not.toHaveBeenCalled();
    view.rerender({ loaded: true });
    await waitFor(() => expect(view.result.current.status).toBe('updated'));
    expect(fetchData).toHaveBeenCalledTimes(1);
  });

  it('uses the bundled snapshot in the browser and skips manual and automatic requests', async () => {
    desktop.enabled = false;
    cache(downloaded, 12);
    const useArchonBuilds = await loadHook();
    const view = renderHook(() => useArchonBuilds(layouts));
    expect(view.result.current.status).toBe('bundled');
    expect(view.result.current.date).toBe(bundled.date);
    act(() => view.result.current.refresh());
    expect(fetchData).not.toHaveBeenCalled();
  });
});

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { TalentLayout } from '../../gameData';
import data from '../../../public/game-data/talent-layouts.json';
import bundled from './retailBuilds.json';
import { validateRetail } from './retailTalents';

vi.mock('../../build', async original => ({ ...(await original<typeof import('../../build')>()), IN_DESKTOP_APP: true }));

const layouts = data.layouts as unknown as Record<string, TalentLayout>;
const key = 'openlogs.archon.retail.github.v1';
const raw = 'https://raw.githubusercontent.com/JovenCalme/OpenLogs/archon-data/retailBuilds.json';
const api = 'https://api.github.com/repos/JovenCalme/OpenLogs/contents/retailBuilds.json?ref=archon-data';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('shares Retail requests, falls back to the API and keeps the last validated data when offline', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse(bundled.date) + 86400000);
  const next = structuredClone(bundled);
  next.date = new Date().toISOString().slice(0, 10);
  next.builds[0].popularity = '12.3%';
  const fetchData = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'))
    .mockRejectedValueOnce(new Error('raw blocked')).mockResolvedValueOnce(Response.json(next));
  vi.stubGlobal('fetch', fetchData);
  const { useRetailBuilds } = await import('./useRetailBuilds');
  const raid = renderHook(() => useRetailBuilds(layouts));
  const player = renderHook(() => useRetailBuilds(layouts));
  await waitFor(() => expect(player.result.current.status).toBe('updated'));
  expect(fetchData.mock.calls.map(c => c[0])).toEqual([raw, api]);
  expect(raid.result.current.date).toEqual(next.date);
  expect([...player.result.current.builds.values()][0].popularity).toBe('12.3%');
  expect(localStorage.getItem('openlogs.archon.github.v1')).toBeNull();
  const cached = localStorage.getItem(key)!;
  expect(JSON.parse(cached).snapshot.date).toBe(next.date);
  act(() => raid.result.current.refresh());
  await waitFor(() => expect(player.result.current.status).toBe('failed'));
  expect(player.result.current.date).toBe(next.date);
  expect(localStorage.getItem(key)).toBe(cached);
  vi.resetModules();
  const fresh = (await import('./useRetailBuilds')).useRetailBuilds;
  expect(renderHook(() => fresh(layouts)).result.current.date).toBe(next.date);
  expect(fetchData).toHaveBeenCalledTimes(4);
});

it('rejects incomplete, stale, misdirected and unmappable Retail snapshots', () => {
  const bad = structuredClone(bundled);
  const validate = () => validateRetail(bad, bundled, layouts);
  bad.date = '2020-01-01';
  expect(validate).toThrow();
  bad.date = bundled.date;
  const first = bad.builds[0];
  bad.builds[0] = { ...first, url: 'https://example.org/' };
  expect(validate).toThrow();
  bad.builds[0] = { ...first, code: bad.builds.at(-1)!.code };
  expect(validate).toThrow();
  bad.builds[0] = { ...first, picks: first.picks.map(() => [1, 99, 1]) };
  expect(validate).toThrow();
  bad.builds.pop();
  expect(validate).toThrow();
});

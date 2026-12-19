import { render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HoverDescription } from '../HoverCard';
import { AuraSpellCard } from './AuraSpellCard';
import { useSpellDetails } from './auraSpellDescriptions';

vi.mock('../../build', async original => ({ ...await original<typeof import('../../build')>(), IN_DESKTOP_APP: true }));
vi.mock('../../i18n/i18n', async original => ({ ...await original<typeof import('../../i18n/i18n')>(), locale: 'zh-CN' }));
afterEach(() => vi.unstubAllGlobals());

const online = (id: number) => Response.json({
  tooltip: `<table><tr><td><a class="whtt-name" href="/cn/spell=${id}/test">在线技能</a><br>30 码范围</td></tr></table>
    <table><tr><td>对目标施放技能。</td></tr></table>`,
  buff: '<table><tr><td>魔法</td></tr></table><table><tr><td>光环使目标减速。</td></tr></table>',
});

it('uses the logged talent entry to request only the spell ID and caches success without reading fallback data', async () => {
  let finish!: (response: Response) => void;
  const remote = new Promise<Response>(resolve => { finish = resolve; });
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => remote);
  vi.stubGlobal('fetch', fetch);
  const talent = <HoverDescription game="retail" entryId={117648} />;
  const first = render(talent);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledWith('https://nether.wowhead.com/tooltip/spell/433901?dataEnv=1&locale=4',
    expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' }));
  finish(online(433901));
  await screen.findByText('对目标施放技能。');
  expect(screen.getByText('30 码范围')).toBeVisible();
  first.unmount();
  render(talent);
  await screen.findByText('对目标施放技能。');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('requests the Forever environment and prefers the dedicated aura description for an aura card', async () => {
  const fetch = vi.fn(async () => online(408521));
  vi.stubGlobal('fetch', fetch);
  render(<AuraSpellCard game="forever" spellId={408521} name="激流" buff />);
  await screen.findByText('光环使目标减速。');
  expect(screen.queryByText('对目标施放技能。')).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith('https://nether.wowhead.com/tooltip/spell/408521?dataEnv=16&locale=4', expect.any(Object));
});

it('falls back after an invalid online response and retries on the next hover', async () => {
  const id = 47528;
  let respondOnline = false;
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith('https:')) return online(respondOnline ? id : 116);
    if (url.includes('/retail-zh-CN/')) return Response.json({ [id]: ['心灵冰冻', '本地打断说明。'] });
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetch);
  const card = <AuraSpellCard game="retail" spellId={id} name="心灵冰冻" />;
  const first = render(card);
  await screen.findByText('本地打断说明。');
  expect(fetch.mock.calls[0][0]).toMatch(/^https:\/\/nether\.wowhead\.com/);
  expect(fetch.mock.calls.slice(1).every(([url]) => url.startsWith('/'))).toBe(true);
  first.unmount();
  respondOnline = true;
  render(card);
  await screen.findByText('对目标施放技能。');
  expect(screen.queryByText('本地打断说明。')).toBeNull();
  expect(fetch.mock.calls.filter(([url]) => url.startsWith('https:'))).toHaveLength(2);
});

it('leaves the full ability page local and sends no request for an invalid spell identifier', async () => {
  const fetch = vi.fn(async (url: string) => Response.json(url.includes('retail-zh-CN')
    ? { 910012: ['本地技能', '本地详情。'] }
    : {}));
  vi.stubGlobal('fetch', fetch);
  const detail = renderHook(() => useSpellDetails(910012, 'retail'));
  await waitFor(() => expect(detail.result.current.description).toBe('本地详情。'));
  expect(fetch.mock.calls.every(([url]) => url.startsWith('/'))).toBe(true);
  const count = fetch.mock.calls.length;
  const invalid = renderHook(() => useSpellDetails(0, 'retail', 'spell'));
  expect(invalid.result.current.pending).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(count);
});

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { GearItem } from '../../api/types';
import { ItemCard } from '../HoverCard';

vi.mock('../../build', async original => ({ ...await original<typeof import('../../build')>(), IN_DESKTOP_APP: true }));
vi.mock('../../i18n/i18n', async original => ({ ...await original<typeof import('../../i18n/i18n')>(), locale: 'zh-CN' }));

const item: GearItem = { itemId: 712, itemLevel: 334, slot: 'head', enchantIds: [0, 0, 0], gems: [] };
const card = (gear: GearItem) => <ItemCard game="retail" item={gear} items={null} enchants={null} />;
const valid = () => Response.json({ tooltip: '物品等级：<!--ilvl-->334<br>在线护甲' });
afterEach(() => vi.unstubAllGlobals());

it('waits for the online response without reading fallback files, then caches success', async () => {
  let finish!: (response: Response) => void;
  const remote = new Promise<Response>(resolve => { finish = resolve; });
  const fetch = vi.fn(() => remote);
  vi.stubGlobal('fetch', fetch);
  const first = render(card(item));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  finish(valid());
  await screen.findByText('在线护甲');
  first.unmount();
  render(card(item));
  await screen.findByText('在线护甲');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('falls back only after failure, retries on the next hover and drops stale local text', async () => {
  const variant = { ...item, bonusIds: [38] };
  let online = false;
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith('https:')) return online ? valid() : Response.json({ tooltip: '物品等级：<!--ilvl-->123<br>错误装等' });
    if (url.includes('/base-')) return Response.json({ items: { 712: { slot: '本地头部' } } });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  const first = render(card(variant));
  await screen.findByText('本地头部');
  expect(fetch.mock.calls[0][0]).toMatch(/^https:\/\/nether\.wowhead\.com/);
  expect(fetch.mock.calls.slice(1).every(([url]) => url.includes('/hover-data/'))).toBe(true);
  expect(screen.queryByText('错误装等')).toBeNull();
  first.unmount();
  online = true;
  render(card(variant));
  await screen.findByText('在线护甲');
  expect(screen.queryByText('本地头部')).toBeNull();
});

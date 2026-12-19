import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { WclPanel } from './WclPanel';
import { WclSettings } from './WclSettings';

const code = 'tkvzfpgxAdNc1Hm2';
const url = `https://cn.classic.warcraftlogs.com/reports/${code}?boss=-2&wipes=2&type=summary&start=730438&end=23258768`;

afterEach(() => vi.unstubAllGlobals());

it('routes a localized link to Classic and pages the selected fight there', async () => {
  const fight = { id: 12, encounterID: 999, name: 'Raid boss', startTime: 1_000, endTime: 41_000, kill: true };
  const invoke = vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>()
    .mockResolvedValueOnce({
      code, revision: 4, startTime: 1796880000000, title: 'Raid log', fights: [fight],
      masterData: { abilities: [{ gameID: 123, name: 'Test spell' }] },
    })
    .mockResolvedValueOnce({ data: [{ timestamp: 1100, type: 'damage', amount: 300, abilityGameID: 123 }], nextPageTimestamp: 2000 })
    .mockResolvedValueOnce({ data: [{ timestamp: 2100, type: 'heal', amount: 70 }], nextPageTimestamp: null });
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const remembered = vi.fn();
  render(<WclPanel initial={null} onSettings={vi.fn()} onOpened={remembered} />);
  await userEvent.type(screen.getByLabelText('Report link or code'), url);
  await userEvent.click(screen.getByRole('button', { name: 'Read report' }));
  await screen.findByRole('heading', { name: 'Raid log' });
  expect(invoke.mock.calls.map(([name]) => name)).toEqual(['wcl_report']);
  expect(invoke).toHaveBeenNthCalledWith(1, 'wcl_report', { site: 'classic', code });
  await userEvent.selectOptions(screen.getByLabelText('Fight'), '12');
  await screen.findByText('Test spell');
  await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
  await screen.findByText('heal');
  expect(invoke).toHaveBeenNthCalledWith(3, 'wcl_events', {
    site: 'classic', code, fight: 12, start: 2_000, end: 41_000, revision: 4,
  });
  expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  expect(remembered).toHaveBeenLastCalledWith(expect.objectContaining({ code, fight: 12 }), expect.anything());
});

it('directs an unconfigured report to the API settings', async () => {
  const invoke = vi.fn().mockRejectedValueOnce('credentials');
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  const onSettings = vi.fn();
  render(<WclPanel initial={{ site: 'classic', code }} onSettings={onSettings} onOpened={vi.fn()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Connect the Warcraft Logs API in Settings');
  await userEvent.click(screen.getByRole('button', { name: 'API settings' }));
  expect(onSettings).toHaveBeenCalledOnce();
  expect(invoke.mock.calls).toEqual([['wcl_report', { site: 'classic', code }]]);
});

it('connects with manually entered credentials and clears the masked secret field on success', async () => {
  const invoke = vi.fn()
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(undefined);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
  render(<WclSettings />);
  const id = screen.getByLabelText('Client ID');
  const secret = screen.getByLabelText('Client Secret');
  const connect = screen.getByRole('button', { name: 'Test and connect' });
  expect(secret).toHaveAttribute('type', 'password');
  expect(connect).toBeDisabled();
  await userEvent.type(id, 'test-client');
  await userEvent.type(secret, 'test-secret');
  await userEvent.click(connect);
  expect(await screen.findByRole('status')).toHaveTextContent('Connected');
  expect(invoke).toHaveBeenCalledWith('wcl_configure', { site: 'global', id: 'test-client', secret: 'test-secret' });
  expect(id).toHaveValue('');
  expect(secret).toHaveValue('');
});

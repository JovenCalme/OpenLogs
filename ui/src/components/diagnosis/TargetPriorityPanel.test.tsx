import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Breakdown, TargetDetail } from '../../api/types';
import { initialState, useApp } from '../../store';
import { breakdownFixture, targetDetailFixture } from '../../test/reportFixtures';
import { TargetPriorityPanel } from './TargetPriorityPanel';

const { breakdownReport, targetDetail } = vi.hoisted(() => ({ breakdownReport: vi.fn(), targetDetail: vi.fn() }));
vi.mock('../../api/client', () => ({ api: { breakdownReport, targetDetail } }));

const openTarget = vi.fn(async () => {});
const targetGroups: Breakdown = {
  ...breakdownFixture,
  group: 'target',
  rows: targetDetailFixture.enemies.map(enemy => ({
    ...breakdownFixture.rows[0],
    key: { kind: 'unit', unit: { kind: 'unit', name: enemy.name } },
    name: enemy.name,
    amount: enemy.damageTaken,
    splits: [],
  })),
};

beforeEach(() => {
  vi.resetAllMocks();
  useApp.setState({ ...initialState(), openTarget });
  breakdownReport.mockImplementation((...args) => Promise.resolve(args[5] === 'target' ? targetGroups : breakdownFixture));
  targetDetail.mockImplementation((_logId: string, _fightIndex: number, name: string): Promise<TargetDetail> => Promise.resolve({ ...targetDetailFixture, name }));
});

describe('TargetPriorityPanel', () => {
  it('keeps the instance scope exact, preserves source totals and identifies a missing kill', async () => {
    const user = userEvent.setup();
    render(<TargetPriorityPanel logId="test" fightIndex={7} />);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Target' }), 'Blightscale Rawling');
    const instances = await screen.findByRole('combobox', { name: 'Enemy instance' });
    await user.selectOptions(instances, '21');
    expect(await screen.findByText('No kill recorded')).toBeVisible();
    expect(screen.getByText('Speronis')).toBeVisible();
    expect(breakdownReport).toHaveBeenLastCalledWith('test', 7, expect.objectContaining({ deathCutoff: null }), {
      perspective: 'friendly', source: [], target: [{ kind: 'instance', actorId: 21 }], ability: [],
    }, 'damageDone', 'source');
    await user.click(screen.getByRole('button', { name: 'Open details for all units with this name' }));
    expect(openTarget).toHaveBeenCalledWith('Blightscale Rawling');
  });

  it('bases player delay on the first recorded single-target hit and keeps uncovered players', async () => {
    const user = userEvent.setup();
    const players = targetDetailFixture.roster;
    targetDetail.mockImplementation((_log: string, _fight: number, name: string) => Promise.resolve({
      ...targetDetailFixture, name,
      units: targetDetailFixture.units.map(unit => unit.actor !== 21 ? unit : {
        ...unit, firstFocusedHit: 4_123,
        focusByPlayer: [{ player: 3, firstFocusedHit: 4_123 }, { player: 5, firstFocusedHit: 4_581 }],
      }),
    }));
    render(<TargetPriorityPanel logId="test" fightIndex={7} players={players} bossName="Ula'tek" />);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Enemy instance' }), '21');
    await screen.findByText('0:04.123');
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('row', { name: /Speronis/ })).toHaveTextContent('+0.458');
    const faelan = within(within(table).getByRole('row', { name: /Faelan/ })).getAllByRole('cell');
    expect(faelan[0]).toHaveTextContent(/^0$/);
    expect(faelan[2]).toHaveTextContent('—');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Enemy instance' }), '');
    expect(screen.queryByRole('columnheader', { name: 'Switch delay' })).toBeNull();
  });

  it('offers a retry when the target list is unavailable', async () => {
    breakdownReport.mockRejectedValueOnce(new Error('Unreachable'));
    render(<TargetPriorityPanel logId="test" fightIndex={7} />);
    expect(await screen.findByText('Target damage unavailable')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('combobox', { name: 'Target' })).toHaveValue("Ula'tek");
  });
});

it('selects adds despite a different encounter title and scopes every request to the selected phase', async () => {
  const user = userEvent.setup();
  targetDetail.mockImplementation((_log: string, _fight: number, name: string) => Promise.resolve({
    ...targetDetailFixture, name, isBoss: name === "Ula'tek",
  }));
  render(<TargetPriorityPanel logId="test" fightIndex={7} bossName="The Haunted Ula'tek" phases={[
    { kind: 'boss', number: 1, name: 'P1', startMs: 0, endMs: 43000 },
    { kind: 'boss', number: 2, name: 'P2', startMs: 43000, endMs: 73000 },
  ]} />);
  await screen.findByRole('combobox', { name: 'Enemy instance' });
  expect(screen.getByRole('combobox', { name: 'Target' })).toHaveValue('Blightscale Rawling');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Phase' }), '1');
  await screen.findByRole('combobox', { name: 'Enemy instance' });
  const range = expect.objectContaining({ startMs: 43000, endMs: 73000 });
  expect(breakdownReport).toHaveBeenCalledWith('test', 7, range, expect.anything(), 'damageDone', 'target');
  expect(targetDetail).toHaveBeenLastCalledWith('test', 7, 'Blightscale Rawling', range, expect.anything());
  expect(breakdownReport).toHaveBeenCalledWith('test', 7, range, expect.anything(), 'damageDone', 'source');
});

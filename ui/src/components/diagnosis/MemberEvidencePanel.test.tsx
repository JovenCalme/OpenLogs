import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeterCategory, MeterData } from '../../api/types';
import { initialState, useApp } from '../../store';
import { overviewFixture } from '../../test/overviewFixture';
import { MemberEvidencePanel } from './MemberEvidencePanel';

const replayMeter = vi.hoisted(() => vi.fn());
vi.mock('../../api/client', () => ({ api: { replayMeter } }));

const openDeathRecap = vi.fn(async () => {});
const meter: MeterData = {
  durationMs: 478_610, spells: {}, units: { 20: 'Friendly guardian' },
  rows: [{ player: 3, amount: 900, perSecond: 1.88 }, { player: 4, amount: 300, perSecond: 0.63 }],
  breakdown: [
    { kind: 'unit', actorId: 3, amount: 250 },
    { kind: 'unit', actorId: 2, amount: 400 },
    { kind: 'unit', actorId: 20, amount: 250 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  useApp.setState({ ...initialState(), openDeathRecap });
  replayMeter.mockImplementation((_logId: string, _fightIndex: number, _filter: unknown, category: MeterCategory, player: number | null) => Promise.resolve({
    ...meter,
    breakdown: category !== 'healingReceived' ? [] : player === 4 ? [{ kind: 'unit', actorId: 2, amount: 300 }] : meter.breakdown,
  }));
});

describe('MemberEvidencePanel', () => {
  it('loads lazily, breaks out healing from self and other sources, and links the confirmed death', async () => {
    const user = userEvent.setup();
    render(<MemberEvidencePanel logId="test" fightIndex={7} overview={overviewFixture} />);
    expect(replayMeter).not.toHaveBeenCalled();
    await user.click(screen.getByText('Member review'));
    expect(await screen.findByText('Friendly guardian')).toBeVisible();
    expect(screen.getByText('Self-healing and absorbs').closest('div')).toHaveTextContent('250');
    expect(screen.getByText('External healing and absorbs').closest('div')).toHaveTextContent('650');
    await user.click(screen.getByRole('button', { name: /0:33\.2/ }));
    expect(openDeathRecap).toHaveBeenCalledWith(3, 33_200);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Player' }), '4');
    expect(screen.getByText('External healing and absorbs').closest('div')).toHaveTextContent('300');
    expect(replayMeter.mock.calls.filter(call => call[3] !== 'healingReceived')).toHaveLength(2);
    expect(replayMeter).toHaveBeenLastCalledWith('test', 7, expect.objectContaining({ deathCutoff: null }), 'healingReceived', 4);
  });
});

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, useApp } from '../../store';
import { recapFixture } from '../../test/reportFixtures';
import { DeathRecapView } from './DeathRecapView';

vi.mock('../../api/client', () => ({ api: {} }));

const focusPlayer = vi.fn(async () => {});
const faelan = recapFixture.deaths[0];

beforeEach(() => {
  useApp.setState({ ...initialState(), focusPlayer });
  focusPlayer.mockClear();
});

afterEach(() => {
  localStorage.removeItem('openlogs.recap.eventsSeconds');
  localStorage.removeItem('openlogs.recap.hpSeconds');
});

describe('DeathRecapView', () => {
  it('changes each lookback independently and remembers both when reopening the recap', async () => {
    const user = userEvent.setup();
    const view = <DeathRecapView recap={faelan} report={recapFixture} />;
    const { unmount } = render(view);
    const events = screen.getByRole('combobox', { name: 'Event history' });
    const hp = screen.getByRole('combobox', { name: 'HP history' });
    expect(events).toHaveValue('3');
    expect(hp).toHaveValue('8');
    expect(screen.queryByText('−7.11 s')).toBeNull();
    await user.selectOptions(events, '15');
    expect(screen.getByRole('table', { name: 'Events · last 15 s' })).toHaveTextContent('−7.11 s');
    expect(hp).toHaveValue('8');
    await user.selectOptions(hp, '2');
    expect(screen.getByRole('img', { name: /last 2 s.*68%.*0%/ })).toBeInTheDocument();
    expect(screen.getByText('−7.11 s')).toBeInTheDocument();
    unmount();
    render(view);
    expect(screen.getByRole('combobox', { name: 'Event history' })).toHaveValue('15');
    expect(screen.getByRole('combobox', { name: 'HP history' })).toHaveValue('2');
  });

  it('falls back to valid defaults and updates the empty state', async () => {
    localStorage.setItem('openlogs.recap.eventsSeconds', '16');
    localStorage.setItem('openlogs.recap.hpSeconds', 'bad');
    render(<DeathRecapView recap={{ ...faelan, events: [] }} report={recapFixture} />);
    expect(screen.getByRole('combobox', { name: 'HP history' })).toHaveValue('8');
    expect(screen.getByText('No damage or healing in the last 3 s.')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Event history' }), '5');
    expect(screen.getByText('No damage or healing in the last 5 s.')).toBeInTheDocument();
  });

  it('tells the death, lists the last 3 s and opens the player', async () => {
    render(<DeathRecapView recap={faelan} report={recapFixture} />);
    expect(screen.getByRole('heading', { level: 2, name: /†/ })).toHaveTextContent('Faelan † 3:59');
    expect(screen.getByText('2× Virulent Spit within 1.0 s').closest('p')).toHaveTextContent(
      '355k each (≈ 37% of max HP). The first hit dropped HP from 74% to 36%, the second was lethal.',
    );
    const rows = within(screen.getByRole('table', { name: 'Events · last 3 s' })).getAllByRole('row');
    expect(rows.slice(1).map((r) => r.textContent)).toEqual([
      "−0.00 sVirulent SpitUla'tek−355,265 (4,923 overkill)0%",
      '−0.83 sRune of Self-MendingFaelan+12,552',
      "−1.01 sVirulent SpitUla'tek−355,26536%",
      "−1.11 sNecrotic VaporsUla'tek−35,44474%",
      '−2.37 sStormstream TotemMulgar (Totem)+14,195',
      '−2.63 sDeadly VenomDebuff−45,99968%',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Faelan' }));
    expect(focusPlayer).toHaveBeenCalledWith(4);
  });
});

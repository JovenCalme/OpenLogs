import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, useApp } from '../../store';
import { breakdownFixture, damageReportFixture } from '../../test/reportFixtures';
import { DamageDoneTab } from './DamageDoneTab';

vi.mock('../../api/client', () => ({ api: {} }));

beforeEach(() => {
  localStorage.clear();
  useApp.setState({ ...initialState(), tab: 'damage', attribution: 'reattributed', showAugDelta: true });
});

const rows = () => within(screen.getByRole('group', { name: 'Damage Done rows' }));

describe('DamageDoneTab', () => {
  it('uses client class colors for player bars with a neutral fill for unknown classes', () => {
    const breakdown = {
      ...breakdownFixture,
      roster: breakdownFixture.roster.map((player) => (player.actorId === 3 ? { ...player, classToken: null } : player)),
    };
    render(<DamageDoneTab report={damageReportFixture} breakdown={breakdown} />);
    expect(rows().getByRole('button', { name: /Speronis/ }).querySelector('.bar-fill-class')).toHaveStyle({
      background: 'var(--wow-class-evoker, var(--faint))',
      width: '50%',
    });
    expect(rows().getByRole('button', { name: /Wendel/ }).querySelector('.bar-fill-normal')).toBeInTheDocument();
    expect(screen.getByRole('complementary').querySelector('.bar-fill-normal')).toBeInTheDocument();
  });

  it('retains target segments when the target color option is on', () => {
    useApp.setState({ colorByTarget: true });
    render(<DamageDoneTab report={damageReportFixture} breakdown={breakdownFixture} />);
    const row = rows().getByRole('button', { name: /Speronis/ });
    expect(row.querySelector('.tstack')).toBeInTheDocument();
    expect(row.querySelector('.bar-fill-class')).toBeNull();
  });

  it('shows the Aug extras of the selected player only in the unfiltered source view', async () => {
    const { rerender } = render(<DamageDoneTab report={damageReportFixture} breakdown={breakdownFixture} />);
    await userEvent.click(rows().getByRole('button', { name: /Speronis/ }));
    expect(within(screen.getByRole('complementary')).getByText('Support by recipient')).toBeInTheDocument();
    expect(rows().getByRole('button', { name: /Speronis/ })).toHaveTextContent('+87.29M');

    useApp.setState({ filters: { ...initialState().filters, other: [{ kind: 'unit', name: "Ula'tek" }] } });
    rerender(<DamageDoneTab report={damageReportFixture} breakdown={breakdownFixture} />);
    expect(within(screen.getByRole('complementary')).queryByText('Support by recipient')).toBeNull();
    expect(rows().getByRole('button', { name: /Speronis/ })).not.toHaveTextContent('+87.29M');
  });

  it('shows hits and their average only once a single source is filtered', () => {
    const { rerender } = render(<DamageDoneTab report={damageReportFixture} breakdown={breakdownFixture} />);
    expect(screen.queryByText('Hits')).toBeNull();
    expect(screen.queryByText('Avg Hit')).toBeNull();

    useApp.setState({ filters: { ...initialState().filters, own: [{ kind: 'player', actorId: 3 }] } });
    rerender(<DamageDoneTab report={damageReportFixture} breakdown={breakdownFixture} />);
    expect(screen.getByText('Hits')).toBeInTheDocument();
    expect(screen.getByText('Avg Hit')).toBeInTheDocument();
  });
});

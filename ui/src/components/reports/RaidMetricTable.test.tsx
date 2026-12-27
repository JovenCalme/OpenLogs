import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { breakdownFixture } from '../../test/reportFixtures';
import type { RaidPerformanceRow } from '../diagnosis/performance';
import { RaidMetricTable } from './RaidMetricTable';

vi.mock('../../api/client', () => ({ api: {} }));

it('uses each single-fight metric’s columns while keeping the amount ranks in an alternate order', () => {
  const [wendel, speronis] = breakdownFixture.rows;
  const breakdown = {
    ...breakdownFixture,
    rows: [{ ...speronis, overheal: 250, healed: 750 }, { ...wendel, casts: 30 }],
  };
  const ranks = new Map([[breakdown.rows[0], 2], [breakdown.rows[1], 1]]);

  const { rerender } = render(<RaidMetricTable tab="damage" breakdown={breakdown} ranks={ranks} />);
  const damage = within(screen.getByRole('group', { name: 'Damage Done rows' }));
  expect(damage.getAllByRole('img', { name: 'DPS' })).toHaveLength(2);
  expect(damage.getByText('Casts')).toBeInTheDocument();
  const first = damage.getByText('Speronis').closest('.rrow');
  expect(first?.firstElementChild).toHaveTextContent('2');
  expect(first?.querySelector('.rrow-name')?.firstElementChild).toHaveClass('player-role-icon');
  expect(damage.queryByRole('button')).toBeNull();

  rerender(<RaidMetricTable tab="healing" breakdown={breakdown} />);
  const healing = within(screen.getByRole('group', { name: 'Healing rows' }));
  expect(healing.getByText('HPS')).toBeInTheDocument();
  expect(healing.getByText('Overheal')).toBeInTheDocument();
  expect(healing.getByText('25.00%')).toBeInTheDocument();
  expect(healing.queryByText('Casts')).toBeNull();

  rerender(<RaidMetricTable tab="taken" breakdown={{ ...breakdown, group: 'target' }} />);
  const taken = within(screen.getByRole('group', { name: 'Damage Taken rows' }));
  expect(taken.getByText('DTPS')).toBeInTheDocument();
  expect(taken.getByText('Hits')).toBeInTheDocument();
  expect(taken.getByText('Absorbed')).toBeInTheDocument();
  expect(taken.queryByText('Overheal')).toBeNull();
});

it('keeps priest damage bars white while the name uses the readable theme colour', () => {
  const breakdown = {
    ...breakdownFixture,
    roster: breakdownFixture.roster.map(player => player.actorId === 3 ? { ...player, classToken: 'PRIEST' } : player),
  };
  render(<RaidMetricTable tab="damage" breakdown={breakdown} />);
  const bar = (name: string) => screen.getByText(name).closest('.rrow')?.querySelector('.bar-fill-class');
  expect(bar('Wendel')).toHaveStyle({ background: 'var(--wow-class-priest, var(--faint))', width: '100%' });
  expect(screen.getByText('Wendel').closest('.player-name')).toHaveStyle({ color: 'var(--class-priest)' });
  expect(bar('Speronis')).toHaveStyle({ background: 'var(--wow-class-evoker, var(--faint))', width: '50%' });
});

it('marks only diagnosed players and only on damage and healing', () => {
  const player = breakdownFixture.roster.find((row) => row.actorId === 3)!;
  const diagnosis: RaidPerformanceRow = {
    player, amount: 2_000_000, perSecond: 200_000, healing: null, absorbs: null, overhealPct: null, aliveMs: 10_000, deathCount: 0,
    benchmark: { kind: 'role', peers: 2, perSecond: 300_000, differencePct: -33.33 }, eligibleForReview: true, needsReview: true,
  };
  const performance = new Map([[player.actorId, diagnosis]]);
  const { rerender } = render(<RaidMetricTable tab="damage" breakdown={breakdownFixture} performance={performance} />);
  expect(screen.getByText('Peer median & difference')).toBeInTheDocument();
  expect(screen.getByText('Wendel').closest('.rrow')).toHaveClass('diagnosis-review-row');
  expect(screen.getByText('Speronis').closest('.rrow')).not.toHaveClass('diagnosis-review-row');

  rerender(<RaidMetricTable tab="taken" breakdown={breakdownFixture} performance={performance} />);
  expect(screen.queryByText('Peer median & difference')).toBeNull();
  expect(screen.getByText('Wendel').closest('.rrow')).not.toHaveClass('diagnosis-review-row');
});

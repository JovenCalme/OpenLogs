import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlayerRef } from '../../api/types';
import { TalentCheck } from './TalentCheck';
import { compareTalents, type TalentPlan } from './talentComparison';

vi.mock('./talentComparison', () => ({ compareTalents: vi.fn() }));
vi.mock('../player/overview/TalentTrees', () => ({
  TalentTrees: ({ talents }: { talents: { rank: number }[] }) => <span>Tree rank {talents[0].rank}</span>,
}));

function player(actorId: number, name: string): PlayerRef {
  return { actorId, name, specName: null, specIcon: null, specId: null, classId: null, classToken: null, role: null };
}

function plan(points: number, popularity: string, rank: number): TalentPlan {
  return {
    expected: [30, 16, 5],
    changes: points > 0 ? [{ name: 'Quick Strike', actual: 0, expected: rank }] : [],
    popularity,
    points,
    picks: [{ node: 1, entry: 2, rank }],
  };
}

describe('talent check', () => {
  it('puts differences first, counts matching alternatives, and lets the leader inspect all four builds', async () => {
    const user = userEvent.setup();
    vi.mocked(compareTalents).mockImplementation((member) => {
      const plans = [plan(4, '50.6%', 4), plan(2, '31.0%', 2), plan(1, '10.6%', 1), plan(0, '1.6%', 3)];
      if (member.actorId === 3) return null;
      return {
        tree: 'Arms', actual: [30, 17, 4],
        plans: member.actorId === 1 ? plans : plans.slice(0, 3),
        closest: member.actorId === 1 ? 3 : 2,
      };
    });
    render(<TalentCheck players={[player(1, 'Amy'), player(2, 'Zoe'), player(3, 'Ben')]}
      rows={new Map()} layouts={{}} groupSize={40} />);
    expect(screen.getByRole('combobox')).toHaveValue('20');
    expect(screen.getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['▸ Zoe', '▸ Amy', 'Ben']);
    const amy = screen.getByRole('button', { name: 'Amy' });
    expect(within(amy.closest('tr')!).getByText('Alternative 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Match 1' }));
    expect(screen.queryByRole('button', { name: 'Zoe' })).toBeNull();
    await user.click(amy);
    expect(screen.getByRole('button', { name: /Alternative 3 · 1.6%/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Alternative 2 · 10.6%/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Alternative 1 · 31.0%/ })).toBeInTheDocument();
    expect(screen.getByText('Tree rank 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Recommended · 50.6%/ }));
    expect(screen.getByText('Quick Strike')).toHaveTextContent('0 → 4');
    expect(screen.getByText('Tree rank 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Unavailable 1' }));
    expect(screen.getByRole('rowheader', { name: 'Ben' })).toBeInTheDocument();
    expect(screen.queryByText('Tree rank 4')).toBeNull();
  });

  it('estimates missing group sizes and uses the manually selected size for comparison', async () => {
    const user = userEvent.setup();
    const compare = vi.mocked(compareTalents);
    compare.mockReset().mockReturnValue(null);
    const amy = player(1, 'Amy');
    render(<TalentCheck players={[amy]} rows={new Map()} layouts={null} />);
    expect(screen.getByText('Estimated from logged roster size')).toBeInTheDocument();
    expect(compare).toHaveBeenLastCalledWith(amy, undefined, undefined, 5, expect.any(Array));
    await user.selectOptions(screen.getByRole('combobox'), '10');
    expect(compare).toHaveBeenLastCalledWith(amy, undefined, undefined, 10, expect.any(Array));
    expect(screen.queryByText('Estimated from logged roster size')).toBeNull();
  });
});

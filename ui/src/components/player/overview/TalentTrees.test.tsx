import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TalentLayout } from '../../../gameData';
import { talentLayouts } from '../../../gameData';
import { TalentTrees } from './TalentTrees';

vi.mock('../../../gameData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../gameData')>()),
  talentLayouts: vi.fn(),
}));

vi.mock('../../HoverCard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../HoverCard')>()),
  HoverDescription: ({ game, entryId }: { game: string; entryId: number }) => <span>{`${game}:${entryId}`}</span>,
}));

const entry = (id: number, name: string, maxRank: number) => ({ id, name, icon: null, maxRank });

const layout: TalentLayout = {
  trees: [
    { id: 1, name: 'Ambush', nodes: [{ id: 1, col: 0, row: 0, kind: 'single', entries: [entry(10, 'Quiet Step', 3)] }], edges: [] },
    { id: 2, name: 'Duelling', nodes: [{ id: 2, col: 0, row: 0, kind: 'single', entries: [entry(20, 'Riposte Drill', 1)] }], edges: [] },
    { id: 3, name: 'Shade', nodes: [{ id: 3, col: 0, row: 0, kind: 'single', entries: [entry(30, 'Dusk Veil', 1)] }], edges: [] },
  ],
  hero: [],
};

beforeEach(() => {
  vi.mocked(talentLayouts).mockResolvedValue({ '4': layout });
});

describe('TalentTrees', () => {
  it('hover shows the default entry for an unchosen node and leaving closes it', async () => {
    const user = userEvent.setup();
    render(<TalentTrees talents={[]} game="forever" layoutKey={4} color="#fff468" />);
    const talent = await screen.findByRole('button', { name: 'Quiet Step' });
    await user.hover(talent);
    const tip = screen.getByRole('tooltip');
    expect(talent).toHaveAttribute('aria-describedby', tip.id);
    expect(tip).toHaveTextContent('Ambush talent · rank 0/3');
    expect(tip).toHaveTextContent('forever:10');
    await user.unhover(talent);
    expect(talent).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('focus opens and Escape dismisses the tooltip without moving keyboard focus', async () => {
    const user = userEvent.setup();
    render(<TalentTrees talents={[]} game="forever" layoutKey={4} color="#fff468" />);
    const talent = await screen.findByRole('button', { name: 'Quiet Step' });
    await user.hover(await screen.findByRole('button', { name: 'Riposte Drill' }));
    await user.tab();
    expect(talent).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Quiet Step');
    await user.keyboard('{Escape}');
    expect(talent).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Riposte Drill');
  });

  it('clicking or pressing Enter pins the tooltip and repeating closes it', async () => {
    const user = userEvent.setup();
    render(<TalentTrees talents={[{ node: 1, entry: 10, rank: 2 }]} game="forever" layoutKey={4} color="#fff468" />);
    const talent = await screen.findByRole('button', { name: 'Quiet Step' });
    await user.click(talent);
    await user.unhover(talent);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Ambush talent · rank 2/3');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Partly ranked in this pull');
    await user.click(talent);
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('without a layout every pick is listed by its node', () => {
    render(<TalentTrees talents={[{ node: 71, entry: 710, rank: 1 }, { node: 72, entry: 720, rank: 2 }]} game="retail" layoutKey={null} color="#c69b6d" />);
    const unknown = screen.getByRole('region', { name: 'Talents not in this tree version' });
    expect(within(unknown).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['71', '72']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the trees are missing from the game data when it has none', async () => {
    vi.mocked(talentLayouts).mockResolvedValue(null);
    render(<TalentTrees talents={[{ node: 71, entry: 710, rank: 1 }]} game="retail" layoutKey={577} color="#c69b6d" />);
    expect(await screen.findByRole('region', { name: 'Talent trees are missing from the game data' })).toBeInTheDocument();
  });
});

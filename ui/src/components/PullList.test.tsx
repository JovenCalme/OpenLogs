import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FightRow } from '../api/types';
import { groupPulls, groupRuns } from '../pulls/groupPulls';
import { compareLogFixture } from '../test/compareFixture';
import { dungeonRunFixture, runLogFixture } from '../test/runFixture';
import { PullList, RunCards } from './PullList';

vi.mock('../api/client', () => ({ api: {} }));

const [wipe, , kill] = compareLogFixture.fights;
const FIGHTS = [wipe, { ...wipe, index: 4 }, { ...kill, index: 5 }];

describe('pull list', () => {
  it('fills each boss bar by damage dealt while labelling remaining health', () => {
    const fights = [
      { ...wipe, bossHpPercent: 99.99 },
      { ...wipe, index: 4, bossHpPercent: 73.42 },
      { ...wipe, index: 5, bossHpPercent: null },
      { ...kill, index: 6, bossHpPercent: 5 },
    ];
    const { container } = render(<PullList groups={groupPulls(fights, true)} onOpen={() => {}} onOpenSet={() => {}} />);
    const bars = Array.from(container.querySelectorAll('.hp'), (row) => [
      row.querySelector('.hp-value')?.textContent,
      parseFloat(row.querySelector<HTMLElement>('.bar > span')!.style.width),
    ]);
    expect(bars).toEqual([['99.99%', expect.closeTo(0.01, 5)], ['73.42%', expect.closeTo(26.58, 5)], ['—', 0], ['0%', 100]]);
  });

  it('opens a set of pulls of a boss', async () => {
    const onOpenSet = vi.fn();
    render(<PullList groups={groupPulls(FIGHTS, true)} onOpen={() => {}} onOpenSet={onOpenSet} />);
    await userEvent.click(screen.getByRole('button', { name: "Open All wipes of Ula'tek (2 pulls)" }));
    expect(onOpenSet).toHaveBeenCalledWith({ kind: 'wipes', encounterId: 3492, difficulty: 15, fights: [1, 4] });
  });
});

describe('run cards', () => {
  const [run, dailcry, ...rest] = runLogFixture.fights;
  const trash = (index: number, name: string): FightRow => ({ ...dailcry, index, name, encounterId: 0, bossHpPercent: null, combat: { enemyCount: 1 } });
  const labels = () => screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));

  it('toggles boss fights independently from opening a dungeon visit report', async () => {
    const onOpen = vi.fn();
    render(<RunCards runs={groupRuns(dungeonRunFixture.fights, true)} onOpen={onOpen} />);

    const toggle = screen.getByRole('button', { name: '2 bosses killed · Hide boss fights' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: /Lord Roccor/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Anvilrage Guardsman/ })).toBeInTheDocument();
    expect(onOpen).not.toHaveBeenCalled();

    toggle.focus();
    await userEvent.keyboard('{Enter}');
    const bossFights = screen.getAllByRole('button', { name: /High Interrogator Gerstahn|Lord Roccor/ });
    expect(bossFights.map((button) => button.getAttribute('aria-label'))).toEqual([
      expect.stringContaining('High Interrogator Gerstahn'),
      expect.stringContaining('Lord Roccor'),
    ]);
    await userEvent.click(bossFights[1]);
    await userEvent.click(screen.getByRole('button', { name: 'Open run Blackrock Depths Normal' }));
    expect(onOpen.mock.calls).toEqual([[4], [1]]);
  });

  it('run card folds consecutive trash into one row that expands to the pulls', async () => {
    const onOpen = vi.fn();
    render(<RunCards runs={groupRuns([run, dailcry, trash(10, 'Arathi Knight'), trash(11, 'Arathi Footman'), ...rest], true)} onOpen={onOpen} />);
    const fold = screen.getByRole('button', { name: 'Expand 2 combat pulls' });
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(labels().slice(1, 4)).toEqual(['Open Captain Dailcry, pull 1 of the run', 'Expand 2 combat pulls', 'Open Baron Braunpyke, pull 3 of the run']);

    fold.focus();
    await userEvent.keyboard('{Enter}');
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    expect(labels().slice(2, 6)).toEqual([
      'Collapse 2 combat pulls',
      expect.stringMatching(/^Open combat pull Arathi Knight,/),
      expect.stringMatching(/^Open combat pull Arathi Footman,/),
      'Open Baron Braunpyke, pull 3 of the run',
    ]);
    await userEvent.click(screen.getByRole('button', { name: /^Open combat pull Arathi Footman/ }));
    expect(onOpen).toHaveBeenCalledWith(11);

    await userEvent.click(fold);
    expect(screen.queryByRole('button', { name: /^Open combat pull/ })).not.toBeInTheDocument();
  });

  it('shows a single combat pull between boss pulls as its own row', async () => {
    const onOpen = vi.fn();
    render(<RunCards runs={groupRuns([run, dailcry, trash(10, 'Arathi Knight'), ...rest], true)} onOpen={onOpen} />);
    expect(labels().slice(1, 4)).toEqual([
      'Open Captain Dailcry, pull 1 of the run',
      expect.stringMatching(/^Open combat pull Arathi Knight,/),
      'Open Baron Braunpyke, pull 3 of the run',
    ]);
    await userEvent.click(screen.getByRole('button', { name: /^Open combat pull Arathi Knight/ }));
    expect(onOpen).toHaveBeenCalledWith(10);
  });

  it('keeps the fold open when aborted pulls are shown', async () => {
    const short = { ...trash(10, 'Arathi Knight'), outcome: 'ended' as const, durationMs: 4_000 };
    const fights = [run, dailcry, short, trash(11, 'Arathi Footman'), trash(12, 'Arathi Footman'), ...rest];
    const { rerender } = render(<RunCards runs={groupRuns(fights, true)} onOpen={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'Expand 2 combat pulls' }));

    rerender(<RunCards runs={groupRuns(fights, false)} onOpen={() => {}} />);
    expect(screen.getByRole('button', { name: 'Collapse 3 combat pulls' })).toHaveAttribute('aria-expanded', 'true');
  });
});

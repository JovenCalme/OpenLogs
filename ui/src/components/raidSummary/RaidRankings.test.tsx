import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { Breakdown, SetDeaths } from '../../api/types';
import { breakdownFixture, damageReportFixture, deathsReportFixture, interruptsReportFixture } from '../../test/reportFixtures';
import { raidPeers } from './raidPeers';
import { raidSections } from '../../pulls/raidSections';
import { compareLogFixture } from '../../test/compareFixture';

import { RaidRankings } from './RaidRankings';
import { exportRaidSummaryPng } from './exportPng';

const raid = { kind: 'hyjalSummit', groupSize: 20, encounterCount: 13 } as const;
const [wipe, , kill] = compareLogFixture.fights;
const { raids: [section] } = raidSections({ ...compareLogFixture, fights: [
  { ...wipe, index: 1, encounterId: 3348, raid },
  { ...kill, index: 2, encounterId: 3348, raid },
  { ...kill, index: 3, encounterId: 3348, difficulty: 9, raid },
  { ...kill, index: 4, encounterId: 3346, raid },
  { ...wipe, index: 5, encounterId: 3349, raid },
] }, false);

vi.mock('../../api/client', () => ({ api: { pullSet: vi.fn() } }));
vi.mock('./exportPng', async importOriginal => ({
  ...(await importOriginal<typeof import('./exportPng')>()),
  exportRaidSummaryPng: vi.fn(),
}));

const roster = [3, 5, 6].map(actorId => ({ ...breakdownFixture.roster[0], actorId, role: 'damage' as const }));
const damage = { ...damageReportFixture, roster, durationMs: 100000,
  players: roster.map(({ actorId }, i) => ({ ...damageReportFixture.players[0], player: actorId, total: i === 1 ? 100 : 200 })) };
const lifetime = roster.map(({ actorId }) => ({ player: actorId, firstDeathMs: null }));
const part = { fightIndex: 2, durationMs: 50000, deaths: [], kills: [], lifetime };
const deaths: SetDeaths = { ...deathsReportFixture, roster, pulls: [part, { ...part, fightIndex: 3 }], byKillingBlow: [], noLethal: 0, byPlayer: [] };

describe('RaidRankings', () => {
  it('keeps tabs outside the roster, remembers order and requests only selected kills', async () => {
    vi.mocked(api.pullSet).mockImplementation(async (_, fights) => {
      const pulls = fights.map(fightIndex => ({ ...part, fightIndex, durationMs: damage.durationMs / fights.length }));
      const playerAmountsByPull = Object.fromEntries(fights.map(index => [index, { 3: 100, 5: 50, 6: 100 }]));
      const table = { ...breakdownFixture, roster, durationMs: damage.durationMs, total: fights.length * 100, playerAmountsByPull };
      return [table, table, breakdownFixture, { ...deaths, pulls }, { ...interruptsReportFixture, pulls }, damage];
    });
    const user = userEvent.setup();
    render(<RaidRankings roster={section.roster} bosses={section.bosses} log={compareLogFixture} />);
    const panel = screen.getByRole('tabpanel');
    expect(panel.closest('details')).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    await within(panel).findByText('300');
    expect(vi.mocked(api.pullSet).mock.calls.at(-1)?.[1]).toEqual([2, 3, 4]);
    const sort = screen.getByRole('combobox');
    await user.selectOptions(sort, 'review');
    expect(screen.getByRole('tabpanel').querySelector('.rrow-static')).toHaveTextContent('Speronis');
    expect(screen.getByRole('tabpanel').querySelector('.rrow-static')).toHaveClass('diagnosis-review-row');
    await user.click(screen.getByRole('tab', { name: /Healing/ }));
    expect(sort).toHaveValue('desc');
    expect(within(screen.getByRole('tabpanel')).getByText('HPS')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: /Damage Done/ }));
    expect(sort).toHaveValue('review');
    expect(api.pullSet).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText('Boss roster'));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: 'Nythus the Dreambound' }));
    expect(within(screen.getByRole('tabpanel')).queryByText('300')).toBeNull();
    await within(screen.getByRole('tabpanel')).findByText('100');
    expect(vi.mocked(api.pullSet).mock.calls.at(-1)?.[1]).toEqual([4]);
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByRole('status')).toHaveTextContent('Select at least one');
    await user.click(screen.getByRole('button', { name: 'Select all' }));
    await user.click(screen.getByText('Boss roster'));
    expect(await screen.findByText('300')).toBeVisible();
  });

  it('exports every displayed player in the selected kill scope and sort order', async () => {
    const members = Array.from({ length: 20 }, (_, i) => ({
      ...roster[0], actorId: i + 10, name: 'Member ' + (i + 1),
    }));
    vi.mocked(api.pullSet).mockImplementation(async (_, fights) => {
      const durationMs = part.durationMs * fights.length;
      const total = 210 * fights.length;
      const rows = members.map(({ actorId, name }, i): Breakdown['rows'][number] => {
        const amount = (members.length - i) * fights.length;
        return {
          ...breakdownFixture.rows[0], key: { kind: 'unit', unit: { kind: 'player', actorId } }, name,
          amount, perSecond: amount * 1000 / durationMs, share: amount / total,
        };
      });
      const playerAmountsByPull = Object.fromEntries(fights.map(index => [
        index, Object.fromEntries(members.map(({ actorId }, i) => [actorId, members.length - i])),
      ]));
      const table = { ...breakdownFixture, roster: members, rows, durationMs, total, playerAmountsByPull };
      const pulls = fights.map(fightIndex => ({ ...part, fightIndex, lifetime: [] }));
      const kickPulls = fights.map(fightIndex => ({ fightIndex, durationMs: part.durationMs, interrupts: [], dispels: [], missed: [] }));
      return [table, table, table, { ...deaths, roster: members, pulls }, { ...interruptsReportFixture, pulls: kickPulls }, { ...damage, players: [] }];
    });
    const save = vi.mocked(exportRaidSummaryPng).mockClear().mockResolvedValueOnce(true);
    const user = userEvent.setup();
    render(<RaidRankings roster={section.roster} bosses={section.bosses} log={compareLogFixture} />);
    const exportButton = screen.getByRole('button', { name: 'Export rankings PNG' });
    expect(exportButton).toBeDisabled();
    expect(await screen.findByText('Member 20')).toBeVisible();
    await user.click(screen.getByText('Boss roster'));
    await user.click(screen.getByRole('checkbox', { name: 'Nythus the Dreambound' }));
    expect(exportButton).toBeDisabled();
    expect(await screen.findByText('Member 20')).toBeVisible();
    await user.selectOptions(screen.getByRole('combobox'), 'asc');

    const expected = members.map(({ name }, i) => ({
      name, rank: i + 1, value: String(members.length - i), fraction: (members.length - i) / members.length,
    })).reverse();
    const panel = screen.getByRole('tabpanel');
    const shown = [...panel.querySelectorAll('.rrow-static')].map(row => row.querySelector('.name-label')?.textContent);
    expect(shown).toEqual(expected.map(row => row.name));
    await user.click(exportButton);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      title: expect.stringContaining('Damage Done'),
      subtitle: expect.stringContaining('1/2 bosses selected · 1 kills'),
      fileName: expect.stringContaining('damage'),
      leaderboard: expect.objectContaining({ rows: expected.map(row => expect.objectContaining(row)) }),
    }));
    expect(await screen.findByRole('status')).toHaveTextContent('Rankings PNG is ready.');
    for (const [label, unit] of [['Healing', 'HPS'], ['Damage Taken', 'DTPS']]) {
      await user.click(screen.getByRole('tab', { name: new RegExp(label) }));
      await user.click(exportButton);
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
        leaderboard: expect.objectContaining({ unit, rows: [...expected].reverse().map(row => expect.objectContaining(row)) }),
      }));
    }
    for (const [label, names] of [['Interrupts', ['Faelan', 'Wendel']], ['Dispels', ['Pyrrin']]] as const) {
      await user.click(screen.getByRole('tab', { name: label }));
      await user.click(exportButton);
      expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
        leaderboard: expect.objectContaining({ metric: label, rows: names.map(name => expect.objectContaining({ name, value: '1' })) }),
      }));
    }
    expect(vi.mocked(api.pullSet).mock.calls.at(-1)?.[1]).toEqual([4]);
  });

  it('exports the death counts and disables PNG export for an empty metric or selection', async () => {
    vi.mocked(api.pullSet).mockImplementation(async (_, fights) => {
      const pulls = fights.map(fightIndex => ({ ...part, fightIndex }));
      const playerAmountsByPull = Object.fromEntries(fights.map(index => [index, { 3: 200, 5: 100 }]));
      const table = { ...breakdownFixture, playerAmountsByPull };
      const deathRows = [{ player: 3, pulls: fights.length, deaths: 3 }, { player: 5, pulls: fights.length, deaths: 1 }];
      const kickPulls = fights.map(fightIndex => ({ fightIndex, durationMs: part.durationMs, interrupts: [], dispels: [], missed: [] }));
      return [table, table, table, { ...deaths, roster: breakdownFixture.roster, pulls, byPlayer: deathRows },
        { ...interruptsReportFixture, dispelRows: [], pulls: kickPulls }, damage];
    });
    const save = vi.mocked(exportRaidSummaryPng).mockClear()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('PNG encoding failed'));
    const user = userEvent.setup();
    render(<RaidRankings roster={section.roster} bosses={section.bosses} log={compareLogFixture} />);
    const exportButton = screen.getByRole('button', { name: 'Export rankings PNG' });
    await screen.findByText('Wendel');
    await user.click(screen.getByRole('tab', { name: 'Deaths' }));
    await user.selectOptions(screen.getByRole('combobox'), 'asc');
    await user.click(exportButton);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      fileName: expect.stringContaining('deaths'),
      leaderboard: expect.objectContaining({ rows: [
        expect.objectContaining({ name: 'Speronis', value: '1' }),
        expect.objectContaining({ name: 'Wendel', value: '3' }),
      ] }),
    }));
    expect(screen.queryByRole('status')?.textContent?.trim() ?? '').toBe('');
    await user.click(exportButton);
    expect(await screen.findByRole('status')).toHaveTextContent('Could not export the rankings. Try again.');
    expect(exportButton).toBeEnabled();

    await user.click(screen.getByRole('tab', { name: 'Dispels' }));
    expect(exportButton).toBeDisabled();
    await user.click(screen.getByRole('tab', { name: /Damage Done/ }));
    expect(exportButton).toBeEnabled();
    await user.click(screen.getByText('Boss roster'));
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(exportButton).toBeDisabled();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('ends death downtime at each kill and evaluates survival within attended kills', () => {
    const death = { ...deathsReportFixture.deaths[0], player: 5, t: 45000, resurrectedAt: null, deadUntil: null };
    const table = { ...breakdownFixture, roster, durationMs: 100000,
      playerAmountsByPull: { 2: { 3: 100, 5: 50, 6: 100 }, 3: { 3: 100, 5: 50, 6: 100 } } };
    const result = raidPeers({ ...deaths, pulls: [{ ...part, deaths: [death] }, deaths.pulls[1]] }, table, 'damage', true);
    expect(result.get(5)).toMatchObject({ aliveMs: 95000, needsReview: true });
    const swap = raidPeers({ ...deaths, pulls: [part, { ...deaths.pulls[1], lifetime: lifetime.filter(l => l.player !== 5) }] },
      { ...table, playerAmountsByPull: { 2: { 3: 100, 5: 50, 6: 100 }, 3: { 3: 100, 6: 100 } } }, 'damage', true);
    expect(swap.get(5)).toMatchObject({ aliveMs: 50000, needsReview: true, benchmark: { perSecond: 1 } });
  });

  it('does not flag full-kill damage when vehicle damage dominates or role coverage is insufficient', () => {
    const table = { ...breakdownFixture, roster, durationMs: 100000,
      playerAmountsByPull: { 2: { 3: 100, 5: 25, 6: 100 }, 3: { 3: 100, 5: 25, 6: 100 } } };
    expect(raidPeers(deaths, table, 'damage', false).get(5)?.needsReview).toBe(false);
    const fourth = { ...roster[0], actorId: 7 };
    const pulls = deaths.pulls.map(p => ({ ...p, lifetime: [...p.lifetime, { player: 7, firstDeathMs: null }] }));
    const sparse = raidPeers({ ...deaths, pulls, roster: [...roster, fourth] }, table, 'damage', true);
    expect(sparse.get(5)).toMatchObject({ needsReview: false, eligibleForReview: false });
  });
});

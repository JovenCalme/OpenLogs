import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { SetDeaths } from '../../api/types';
import { breakdownFixture, damageReportFixture, deathsReportFixture, healingReportFixture, interruptsReportFixture } from '../../test/reportFixtures';
import { killPerformance } from './raidReports';
import { raidSections } from '../../pulls/raidSections';
import { compareLogFixture } from '../../test/compareFixture';

import { RaidRankings } from './RaidRankings';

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
      return [{ ...breakdownFixture, total: fights.length * 100 }, breakdownFixture, breakdownFixture,
        { ...deaths, pulls }, { ...interruptsReportFixture, pulls }, damage, healingReportFixture];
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

  it('ends death downtime at each kill and excludes absent time from benchmark eligibility', () => {
    const death = { ...deathsReportFixture.deaths[0], player: 5, t: 45000, resurrectedAt: null, deadUntil: null };
    const result = killPerformance({ ...deaths, pulls: [{ ...part, deaths: [death] }, deaths.pulls[1]] }, damage, healingReportFixture);
    expect(result.damage.find(row => row.player.actorId === 5)).toMatchObject({ aliveMs: 95000, needsReview: true });
    const swap = killPerformance({ ...deaths, pulls: [part, { ...part, lifetime: lifetime.filter(l => l.player !== 5) }] }, damage, healingReportFixture);
    expect(swap.damage.find(row => row.player.actorId === 5)).toMatchObject({ aliveMs: 50000, needsReview: false });
  });
});

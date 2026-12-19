import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { FightRow, LogView, RaidLogOverview } from '../../api/types';
import { overviewFixture } from '../../test/overviewFixture';
import { runLogFixture } from '../../test/runFixture';
import { BossSummaryExport } from './BossSummaryExport';
import { exportRaidSummaryPng } from './exportPng';

vi.mock('../../api/client', () => ({ api: { pullSet: vi.fn() } }));
vi.mock('./exportPng', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./exportPng')>()),
  exportRaidSummaryPng: vi.fn(),
}));

it.each([1, 2])('exports only the selected boss and %i selected pulls', async count => {
  const base = runLogFixture.fights.find(row => row.encounterId > 0)!;
  const selected: FightRow[] = [4, 7].slice(0, count).map(index => ({ ...base, index, name: 'My Boss', outcome: 'kill' }));
  const log: LogView = { ...runLogFixture, fights: [{ ...base, index: 1, name: 'Other Boss' }, ...selected] };
  const report: RaidLogOverview = {
    members: [{ player: { ...overviewFixture.players[0], name: 'Raid Member', role: 'damage' }, deaths: 2, damageDone: 50_000 }],
    spells: {},
    pulls: selected.map(row => ({ fightIndex: row.index, durationMs: 100_000, playerCount: 20,
      damageDone: 100_000, healingDone: 20_000, deathCount: 0, deaths: [], firstDeath: null })),
  };
  vi.mocked(api.pullSet).mockClear().mockResolvedValue([report]);
  vi.mocked(exportRaidSummaryPng).mockImplementationOnce(async (source) => {
    expect(api.pullSet).not.toHaveBeenCalled();
    expect(source.fileName).toContain('-My Boss-');
    if (!('prepare' in source)) throw Error('Expected lazy export');
    const png = await source.prepare();
    expect(png.title).toBe('My Boss');
    expect(png.sections.some(section => section.rows.some(row => row.title === 'Other Boss'))).toBe(false);
    expect(png.sections.some(section => section.title === 'Attempts compared')).toBe(count === 2);
    expect(png.sections.some(section => section.title.startsWith('Raid members'))).toBe(false);
    expect(png.sections.flatMap(section => section.rows).some(row => row.title === 'Raid Member')).toBe(false);
    expect(png.rankings?.[0].rows[0].detail).toBe(count === 1 ? '50% of raid total' : '25% of raid total');
    return true;
  });

  render(<BossSummaryExport log={log} rows={selected} />);
  await userEvent.click(screen.getByRole('button', { name: 'Export raid summary PNG' }));
  expect(await screen.findByText('Raid summary PNG is ready.')).toBeInTheDocument();
  expect(api.pullSet).toHaveBeenCalledTimes(1);
  expect(api.pullSet).toHaveBeenCalledWith(log.id, selected.map(row => row.index), [{ command: 'raid_overview', args: {} }]);
});

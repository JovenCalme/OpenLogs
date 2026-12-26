import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { api } from '../api/client';
import * as easylog from '../api/easylog';
import type { LogSource } from '../api/logSource';
import type { FightRow, LogView, RecentLog } from '../api/types';
import { chooseLog } from '../api/logSource';
import { readWclRecent, saveWclRecent } from '../api/wcl';
import { initialState, useApp } from '../store';
import { overviewFixture } from '../test/overviewFixture';
import { runLogFixture } from '../test/runFixture';

vi.mock('../api/client', () => ({
  api: { openLog: vi.fn(), recentLogs: vi.fn(), reopenRecent: vi.fn(), removeRecent: vi.fn(), quickOverview: vi.fn(), pullSet: vi.fn(), canFollow: vi.fn(() => false), setupTable: vi.fn(async () => ({ rows: [] })) },
}));
vi.mock('../api/logSource', () => ({ chooseLog: vi.fn() }));
const desktop = vi.hoisted(() => ({ enabled: false, wcl: false }));
vi.mock('../build', async (importOriginal) => ({
  ...await importOriginal<typeof import('../build')>(),
  get IN_DESKTOP_APP() { return desktop.enabled; },
  get WCL_ENABLED() { return desktop.enabled && desktop.wcl; },
}));

const LOG_ID = 'WoWCombatLog-100726_185823.txt';
const SOURCE: LogSource = { id: LOG_ID, name: 'WoWCombatLog-100726_185823.txt', size: 230_331_451, lastModified: 0, read: vi.fn() };

const RECENT: RecentLog[] = [
  {
    id: LOG_ID,
    fileName: 'WoWCombatLog-100726_185823.txt',
    sizeBytes: 230_331_451,
    zone: 'The Venomous Abyss',
    startUnixMs: Date.UTC(2026, 9, 7, 19, 3, 2),
    pullCount: 3,
    openedAtUnixMs: 0,
    exists: true,
  },
];

function row(index: number, name: string, encounterId: number, outcome: FightRow['outcome'], durationMs: number, extra: Partial<FightRow> = {}): FightRow {
  return {
    index,
    encounterId,
    name,
    difficulty: 15,
    difficultyLabel: 'Heroic',
    outcome,
    durationMs,
    bossHpPercent: outcome === 'kill' ? 0 : null,
    playerCount: 23,
    startUnixMs: Date.UTC(2026, 9, 7, 19, index * 10),
    zone: 'The Venomous Abyss',
    run: null,
    runIndex: null,
    combat: null,
    ...extra,
  };
}

const LOG: LogView = {
  id: LOG_ID,
  fileName: 'WoWCombatLog-100726_185823.txt',
  sizeBytes: 230_331_451,
  cacheHit: false,
  logVersion: 22,
  build: '12.1.0',
  game: { kind: 'retail' },
  dataGame: 'retail',
  advancedLogging: true,
  brokenLines: 0,
  brokenByEvent: {},
  warnings: [],
  zone: 'The Venomous Abyss',
  startUnixMs: Date.UTC(2026, 9, 7, 19, 3, 2),
  fights: [
    row(1, "Ula'tek", 3492, 'kill', 478_610),
    row(2, 'Nymrissa Wavecaller', 3379, 'wipe', 19, { difficulty: 233, difficultyLabel: null, playerCount: 16 }),
    row(3, 'Nymrissa Wavecaller', 3379, 'kill', 281_817, { difficulty: 233, difficultyLabel: null }),
  ],
};

beforeEach(() => {
  vi.mocked(api.recentLogs).mockReset().mockResolvedValue(RECENT);
  vi.mocked(api.openLog).mockReset().mockResolvedValue(LOG);
  vi.mocked(api.reopenRecent).mockReset().mockResolvedValue(SOURCE);
  vi.mocked(api.removeRecent).mockReset().mockResolvedValue(undefined);
  vi.mocked(api.quickOverview).mockReset().mockResolvedValue(overviewFixture);
  vi.mocked(api.pullSet).mockReset().mockImplementation(async (_id, _fights, commands) =>
    commands.some(command => command.command === 'raid_overview')
      ? [{ pulls: [], members: [], spells: {} }]
      : [{ overview: overviewFixture, pulls: [] }]);
  vi.mocked(chooseLog).mockReset();
  localStorage.clear();
  useApp.setState(initialState());
});
afterEach(() => {
  desktop.enabled = false;
  desktop.wcl = false;
  vi.unstubAllGlobals();
});

describe('start page', () => {
  it('hides online controls and saved WCL reports without removing them or blocking local logs', async () => {
    desktop.enabled = true;
    const entry = {
      ref: { site: 'classic', code: 'AbCdEF1234567890' },
      title: 'Saved online raid', zone: null, fights: 1, startedAt: 1, addedAt: 2,
    } as const;
    saveWclRecent([entry]);
    render(<App />);

    const local = await screen.findByRole('button', { name: /^WoWCombatLog/ });
    expect(screen.queryByRole('button', { name: 'Open WCL report…' })).not.toBeInTheDocument();
    expect(screen.queryByText('Saved online raid')).not.toBeInTheDocument();
    expect(readWclRecent()).toEqual([entry]);
    await userEvent.click(local);
    expect(await screen.findByRole('heading', { name: LOG_ID })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const settings = await screen.findByRole('dialog', { name: 'Settings' });
    expect(within(settings).queryByRole('heading', { name: 'Warcraft Logs API' })).not.toBeInTheDocument();
    expect(within(settings).queryByLabelText('Client ID')).not.toBeInTheDocument();
  });

  it('switches between local and WCL recents without moving them or sending a WCL entry to the local importer', async () => {
    desktop.enabled = true;
    desktop.wcl = true;
    const code = 'AbCdEF1234567890';
    const title = 'Online raid';
    const fight = { id: 3, encounterID: 123, name: 'Raid boss', startTime: 0, endTime: 10_000, kill: true };
    vi.mocked(api.recentLogs).mockResolvedValue([{ ...RECENT[0], openedAtUnixMs: 20 }]);
    saveWclRecent([{ ref: { site: 'global', code, fight: 3 }, title, zone: null, fights: 1, startedAt: 1, addedAt: 10 }]);
    const invoke = vi.fn(async (command: string) => {
      if (command === 'wcl_report') return { code, title, startTime: 1, fights: [fight] };
      if (command === 'wcl_events') return { data: [], nextPageTimestamp: null };
      throw new Error(command);
    });
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
    render(<App />);

    const local = await screen.findByRole('button', { name: /^WoWCombatLog/ });
    const online = screen.getByRole('button', { name: /^Online raid/ });
    expect(local).toHaveTextContent('Local');
    expect(online).toHaveTextContent('WCL');
    expect(screen.queryByRole('button', { name: 'Reparse Online raid' })).not.toBeInTheDocument();
    const list = within(local.closest('ul')!);
    const firstEntry = () => list.getAllByRole('listitem')[0];
    expect(firstEntry()).toContainElement(local);

    await userEvent.click(online);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.getByLabelText('Fight')).toHaveValue('3');
    expect(online).toHaveAttribute('aria-current', 'true');
    expect(firstEntry()).toContainElement(local);
    expect(api.reopenRecent).not.toHaveBeenCalled();

    await userEvent.click(local);
    expect(await screen.findByRole('heading', { name: LOG_ID })).toBeInTheDocument();
    expect(api.reopenRecent).toHaveBeenCalledWith(LOG_ID);
    expect(local).toHaveAttribute('aria-current', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Remove Online raid from the list' }));
    expect(screen.queryByRole('button', { name: /^Online raid/ })).not.toBeInTheDocument();
    expect(api.removeRecent).not.toHaveBeenCalled();
  });

  it('offers the bundled Easylog download before and after opening a log', async () => {
    render(<App />);
    const download = screen.getByRole('link', { name: 'Download Easylog' });
    expect(download).toHaveAttribute('download', 'Easylog-1.1.5.zip');
    expect(download.getAttribute('href')).toMatch(/\/addons\/Easylog-1\.1\.5\.zip$/);

    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog-100726_185823\.txt/ }));
    await screen.findByRole('heading', { name: LOG_ID });
    expect(screen.getByRole('link', { name: 'Download Easylog' })).toHaveAttribute('href', download.getAttribute('href'));
  });

  it('shows file counts and a no-change notice for the Easylog installer', async () => {
    const supported = vi.spyOn(easylog, 'canInstallEasylog').mockReturnValue(true);
    const install = vi.spyOn(easylog, 'installEasylog')
      .mockResolvedValueOnce({ kind: 'updated', written: 2, unchanged: 3 })
      .mockResolvedValueOnce({ kind: 'updated', written: 0, unchanged: 6 });
    try {
      render(<App />);
      const button = screen.getByRole('button', { name: 'Install or update Easylog…' });
      await userEvent.click(button);
      expect(await screen.findByText('Easylog is ready. Files written 2 · Files unchanged 3')).toBeInTheDocument();
      await userEvent.click(button);
      expect(await screen.findByText('Easylog is up to date. No files needed updating.')).toBeInTheDocument();
    } finally {
      install.mockRestore();
      supported.mockRestore();
    }
  });

  it('opens the Windows ZIP save dialog and shows cancellation and success', async () => {
    const native = vi.spyOn(easylog, 'canUseNativeEasylog').mockReturnValue(true);
    const save = vi.spyOn(easylog, 'saveEasylog').mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    try {
      render(<App />);
      const button = screen.getByRole('button', { name: 'Save ZIP…' });
      expect(screen.queryByRole('link', { name: 'Download Easylog' })).toBeNull();
      await userEvent.click(button);
      expect(await screen.findByText('ZIP save cancelled.')).toBeInTheDocument();
      await userEvent.click(button);
      expect(await screen.findByText('Easylog ZIP saved.')).toBeInTheDocument();
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      save.mockRestore();
      native.mockRestore();
    }
  });

  it('lists recent logs and opens one', async () => {
    render(<App />);
    const entry = await screen.findByRole('button', { name: /^WoWCombatLog-100726_185823\.txt/ });
    expect(entry).toHaveTextContent('3 pulls');
    await userEvent.click(entry);
    expect(api.reopenRecent).toHaveBeenCalledWith(LOG_ID);
    expect(api.openLog).toHaveBeenCalledWith(SOURCE, expect.any(Function), 'reuse');
    expect(await screen.findByRole('region', { name: "Ula'tek" })).toBeInTheDocument();
  });

  it('reparses a recent directory log from the original file without removing it', async () => {
    const id = `forever:folder:${LOG_ID}`;
    vi.mocked(api.recentLogs).mockResolvedValue([{ ...RECENT[0], id }]);
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: `Reparse ${LOG_ID}` }));
    expect(api.reopenRecent).toHaveBeenCalledWith(id);
    expect(api.openLog).toHaveBeenCalledWith(SOURCE, expect.any(Function), 'rebuild');
    expect(api.removeRecent).not.toHaveBeenCalled();
    expect(await screen.findByRole('region', { name: "Ula'tek" })).toBeInTheDocument();
  });

  it('flags recent logs that cannot be opened without choosing them again', async () => {
    vi.mocked(api.recentLogs).mockResolvedValue([{ ...RECENT[0], exists: false }]);
    render(<App />);
    const entry = await screen.findByRole('button', { name: /^WoWCombatLog/ });
    expect(entry).toHaveTextContent('Choose the file again to open it');
    expect(entry).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByRole('button', { name: /^Reparse / })).not.toBeInTheDocument();
  });

  it('identifies an open drag-and-drop log without claiming it needs to be chosen again', async () => {
    vi.mocked(api.recentLogs).mockResolvedValue([{ ...RECENT[0], exists: false }]);
    vi.mocked(chooseLog).mockResolvedValue({ name: SOURCE.name, open: async () => SOURCE });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Open log…' }));
    const title = await screen.findByRole('heading', { name: LOG_ID });
    expect(title).toHaveFocus();
    const entry = screen.getByRole('button', { name: /^WoWCombatLog/ });
    expect(entry).toHaveAttribute('aria-current', 'true');
    expect(entry).toHaveTextContent('Open now');
    expect(entry).not.toHaveTextContent('Choose the file again');
  });

  it('removes a recent log from the list by its × or its context menu', async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: `Remove ${LOG_ID} from the list` }));
    expect(api.removeRecent).toHaveBeenCalledWith(LOG_ID);

    const entry = await screen.findByRole('button', { name: /^WoWCombatLog/ });
    await userEvent.pointer({ keys: '[MouseRight]', target: entry });
    await userEvent.click(screen.getByRole('menuitem', { name: 'Remove from list' }));
    expect(api.removeRecent).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('names the game of the log and the events most of its unreadable lines belong to', async () => {
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      game: { kind: 'other', projectId: 7 },
      brokenLines: 1_210,
      brokenByEvent: { SPELL_HEAL: 300, SWING_DAMAGE: 2, SPELL_DAMAGE: 900, SPELL_ENERGIZE: 8 },
    });
    vi.mocked(chooseLog).mockResolvedValue({ name: SOURCE.name, open: async () => SOURCE });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Open log…' }));
    expect(await screen.findByText('Project 7')).toBeInTheDocument();
    const skipped = screen.getByText(/unreadable lines/);
    expect(skipped).toHaveTextContent('SPELL_DAMAGE (900), SPELL_HEAL (300) and SPELL_ENERGIZE (8)');
    expect(skipped).not.toHaveTextContent('SWING_DAMAGE');
  });

  it('opens a log chosen in the file dialog', async () => {
    vi.mocked(chooseLog).mockResolvedValue({ name: SOURCE.name, open: async () => SOURCE });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Open log…' }));
    expect(api.openLog).toHaveBeenCalledWith(SOURCE, expect.any(Function), 'reuse');
  });

  it('points to dropping the log when the file dialog returns without one, until a log opens', async () => {
    vi.mocked(chooseLog).mockResolvedValue(null);
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Open log…' }));
    expect(await screen.findByRole('status', { name: 'No file selected' })).toHaveTextContent('Drag the log onto this page');

    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    await screen.findByRole('region', { name: "Ula'tek" });
    expect(screen.queryByRole('status', { name: 'No file selected' })).not.toBeInTheDocument();
  });

  it('groups pulls and hides aborted ones until the toggle is cleared', async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const nymrissa = await screen.findByRole('region', { name: 'Nymrissa Wavecaller' });
    expect(nymrissa).toHaveTextContent('Difficulty 233 · 2 pulls · killed on pull #2');
    expect(within(nymrissa).queryByText('Aborted')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Hide aborted pulls (< 10 s)'));
    expect(within(nymrissa).getByText('Aborted')).toBeInTheDocument();
    expect(within(nymrissa).getByText('0.0 s')).toBeInTheDocument();
  });

  it('gives the user an action when the short-fight filter hides every pull', async () => {
    vi.mocked(api.openLog).mockResolvedValue({ ...LOG, fights: [LOG.fights[1]] });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const empty = await screen.findByRole('region', { name: 'Short fights are hidden' });
    await userEvent.click(within(empty).getByRole('button', { name: 'Show short fights' }));
    expect(await screen.findByRole('region', { name: 'Nymrissa Wavecaller' })).toHaveTextContent('Aborted');
  });

  it('opens a pull', async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    await userEvent.click(await screen.findByRole('button', { name: "Open pull 1 of Ula'tek" }));
    expect(api.quickOverview).toHaveBeenCalledWith(LOG_ID, 1, { startMs: null, endMs: null, attribution: 'reattributed', includeOverkill: false, deathCutoff: null });
  });

  it('opens a pull set of a boss', async () => {
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      fights: [row(1, "Ula'tek", 3492, 'wipe', 201_000), row(2, "Ula'tek", 3492, 'wipe', 254_000), row(3, "Ula'tek", 3492, 'kill', 478_610)],
    });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    await userEvent.click(await screen.findByRole('button', { name: "Open All wipes of Ula'tek (2 pulls)" }));
    expect(useApp.getState().view).toMatchObject({ kind: 'set', set: { kind: 'wipes', fights: [1, 2] } });
    expect(api.pullSet).toHaveBeenCalledWith(LOG_ID, [1, 2], expect.anything(), expect.anything());
  });

  it('opens raid review for all visible pulls of a boss', async () => {
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      fights: [row(1, "Ula'tek", 3492, 'wipe', 201_000), row(2, "Ula'tek", 3492, 'kill', 478_610)],
    });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    await userEvent.click(await screen.findByRole('button', { name: "Review issues for Ula'tek" }));
    expect(useApp.getState()).toMatchObject({ tab: 'diagnosis', view: { kind: 'set', set: { kind: 'all', fights: [1, 2] } } });
  });

  it('shows independent kill rankings and roster selection for each Retail raid in one log', async () => {
    const palace = { instanceId: 2657, zone: 'Nerub-ar Palace', groupSize: 20 };
    const undermine = { instanceId: 2769, zone: 'Liberation of Undermine', groupSize: 20 };
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      fights: [
        row(1, 'Ulgrax the Devourer', 2902, 'kill', 120_000, palace),
        row(2, 'The Bloodbound Horror', 2917, 'wipe', 96_000, palace),
        row(3, 'The Bloodbound Horror', 2917, 'kill', 105_000, palace),
        row(4, 'Sikran', 2898, 'wipe', 77_000, palace),
        row(5, 'Vexie and the Geargrinders', 3009, 'kill', 145_000, undermine),
        row(6, 'Palace Sentinel', 0, 'kill', 28_000, { ...palace, combat: { enemyCount: 1 } }),
      ],
    });

    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const first = within(await screen.findByRole('region', { name: 'Nerub-ar Palace' }));
    const second = within(screen.getByRole('region', { name: 'Liberation of Undermine' }));
    for (const raid of [first, second]) {
      const ranking = raid.getByRole('region', { name: 'Boss kill rankings' });
      expect(ranking.closest('details')).toBeNull();
      expect(within(ranking).getAllByRole('tab')).toHaveLength(6);
      await user.click(raid.getByText('Boss roster', { exact: true }));
    }

    const rankings = () => vi.mocked(api.pullSet).mock.calls
      .filter(([, , commands]) => commands.some(({ command }) => command === 'breakdown_report'))
      .map(([, fights]) => fights);
    await waitFor(() => expect(rankings()).toEqual(expect.arrayContaining([[1, 3], [5]])));
    expect(first.getByRole('checkbox', { name: 'Sikran' })).toBeDisabled();
    expect(first.getByRole('checkbox', { name: 'The Bloodbound Horror' })).toBeChecked();
    await user.click(first.getByRole('checkbox', { name: 'Ulgrax the Devourer' }));
    await waitFor(() => expect(rankings()).toContainEqual([3]));
    expect(new Set(rankings().map(fights => fights.join(',')))).toEqual(new Set(['1,3', '5', '3']));
    expect(second.getByRole('checkbox', { name: 'Vexie and the Geargrinders' })).toBeChecked();
    const trashToggle = first.getByRole('button', { name: /Trash pulls · 1/ });
    expect(trashToggle).toHaveAttribute('aria-expanded', 'false');
    expect(first.queryByRole('region', { name: 'Trash pulls' })).toBeNull();
    await user.click(trashToggle);
    expect(first.getByRole('region', { name: 'Trash pulls' })).toHaveTextContent('Palace Sentinel');
  });

  it('groups Forever boss and combat pulls by raid and counts each defeated boss once', async () => {
    const barrow = { kind: 'barrowDeeps', groupSize: 10, encounterCount: 8 } as const;
    const hyjal = { kind: 'hyjalSummit', groupSize: 20, encounterCount: 13 } as const;
    const onyxia = { kind: 'onyxiasLair', groupSize: 40, encounterCount: 1 } as const;
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      game: { kind: 'forever' },
      dataGame: 'forever',
      build: '1.60.1.71346',
      fights: [
        row(1, 'Well of Sorrow', 3483, 'kill', 60_000, { raid: barrow }),
        row(2, 'Well of Sorrow', 3483, 'kill', 55_000, { raid: barrow, difficulty: 9 }),
        row(3, 'Time-Lost Battalion', 3339, 'wipe', 62_000, { raid: hyjal }),
        row(4, 'Onyxia', 1084, 'kill', 88_000, { raid: onyxia }),
        row(5, 'Furbolg', 0, 'ended', 25_000, { raid: barrow, combat: { enemyCount: 1 } }),
        row(6, 'Umbrinoth', 3488, 'kill', 70_000, { raid: barrow, difficulty: 243 }),
      ],
    });

    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const barrowSection = await screen.findByRole('region', { name: 'The Barrow Deeps' });
    expect(barrowSection).toHaveTextContent('10 players · 1/8 bosses killed in this log');
    expect(barrowSection).toHaveTextContent('Additional bosses killed: 1');
    await userEvent.click(within(barrowSection).getByText('Boss roster', { exact: true }));
    const roster = within(barrowSection).getAllByRole('listitem').filter((item) => item.closest('.raid-roster'));
    expect(roster).toHaveLength(9);
    expect(roster[0]).toHaveTextContent('ChillhowlNo visible pulls');
    expect(roster.at(-1)).toHaveTextContent('UmbrinothAdditional boss');
    expect(within(barrowSection).getAllByRole('region', { name: 'Well of Sorrow' })).toHaveLength(2);
    await userEvent.click(within(barrowSection).getByRole('button', { name: /Trash pulls/ }));
    expect(within(barrowSection).getByRole('button', { name: /Open combat pull Furbolg/ })).toBeInTheDocument();
    const hyjalSection = screen.getByRole('region', { name: 'Hyjal Summit' });
    expect(hyjalSection).toHaveTextContent('20 players · 0/13 bosses killed in this log');
    await userEvent.click(within(hyjalSection).getByText('Boss roster', { exact: true }));
    expect(within(hyjalSection).getByText('Attempted')).toBeInTheDocument();
    expect(within(hyjalSection).getByText('The Wild King')).toBeInTheDocument();
    const onyxiaSection = screen.getByRole('region', { name: "Onyxia's Lair" });
    expect(onyxiaSection).toHaveTextContent('40 players · 1/1 bosses killed in this log');
    await userEvent.click(within(onyxiaSection).getByRole('button', { name: 'Open pull 1 of Onyxia' }));
    expect(api.quickOverview).toHaveBeenLastCalledWith(LOG_ID, 4, expect.anything());
  });
});

describe('Mythic+ runs', () => {
  it('shows each run above the raid bosses and opens the run or one of its boss pulls', async () => {
    vi.mocked(api.openLog).mockResolvedValue(runLogFixture);
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const run = await screen.findByRole('region', { name: 'Priory of the Sacred Flame +12' });
    const regions = screen.getAllByRole('region');
    expect(regions.indexOf(run)).toBeLessThan(regions.indexOf(screen.getByRole('region', { name: "Ula'tek" })));
    expect(within(run).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual([
      'Open run Priory of the Sacred Flame +12',
      'Open Captain Dailcry, pull 1 of the run',
      'Open Baron Braunpyke, pull 3 of the run',
      'Open Baron Braunpyke, pull 4 of the run',
      'Open Prioress Murrpray, pull 5 of the run',
    ]);
    await userEvent.click(within(run).getByRole('button', { name: 'Open Baron Braunpyke, pull 4 of the run' }));
    expect(api.quickOverview).toHaveBeenLastCalledWith(runLogFixture.id, 5, { startMs: null, endMs: null, attribution: 'reattributed', includeOverkill: false, deathCutoff: null });
    useApp.setState({ view: { kind: 'start' } });
    await userEvent.click(await screen.findByRole('button', { name: 'Open run Priory of the Sacred Flame +12' }));
    expect(api.quickOverview).toHaveBeenLastCalledWith(runLogFixture.id, 1, { startMs: null, endMs: null, attribution: 'reattributed', includeOverkill: false, deathCutoff: null });
  });
});

describe('combat pulls', () => {
  const trash = (index: number, name: string, more: number, outcome: FightRow['outcome'], durationMs: number) =>
    row(index, name, 0, outcome, durationMs, { bossHpPercent: null, playerCount: 19, combat: { enemyCount: more + 1 } });

  it('labels raid trash separately and keeps it folded until requested', async () => {
    const raid = { kind: 'hyjalSummit', groupSize: 20, encounterCount: 13 } as const;
    vi.mocked(api.openLog).mockResolvedValue({ ...LOG, fights: [{ ...trash(1, 'Ancient', 0, 'kill', 36200), raid }] });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const toggle = await screen.findByRole('button', { name: /Trash pulls · 1/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Trash pulls' })).toBeNull();
    await userEvent.click(toggle);
    expect(screen.getByRole('region', { name: 'Trash pulls' })).toHaveTextContent('Ancient');
    await userEvent.click(toggle);
    expect(screen.queryByRole('region', { name: 'Trash pulls' })).toBeNull();
  });

  it('combat section lists pulls in order and hides short non-kills when toggled', async () => {
    const raid = { instanceId: 3004, groupSize: 20 };
    vi.mocked(api.openLog).mockResolvedValue({
      ...LOG,
      fights: [
        { ...LOG.fights[0], ...raid },
        { ...trash(4, 'Venomfang Juggernaut', 1, 'kill', 36_200), ...raid },
        { ...trash(5, "Nek'zali the Soulcoiler", 0, 'ended', 400), ...raid },
        { ...trash(6, 'Venomfang Juggernaut', 26, 'ended', 74_100), ...raid },
        { ...trash(7, 'Vigilant Protector', 0, 'kill', 4_000), ...raid },
      ],
    });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const sectionScope = within(await screen.findByRole('region', { name: 'The Venomous Abyss' }));
    const toggle = await sectionScope.findByRole('button', { name: /^Trash pulls/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    const section = await sectionScope.findByRole('region', { name: 'Trash pulls' });
    const labels = () => within(section).getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(labels()).toEqual([
      'Open combat pull Venomfang Juggernaut and 1 more enemy, Kill after 0:36, started 19:40',
      'Open combat pull Venomfang Juggernaut and 26 more enemies, Ended after 1:14, started 20:00',
      'Open combat pull Vigilant Protector, Kill after 0:04, started 20:10',
    ]);
    await userEvent.click(screen.getByLabelText('Hide aborted pulls (< 10 s)'));
    expect(labels()[1]).toBe("Open combat pull Nek'zali the Soulcoiler, Ended after 0.4 s, started 19:50");

    await userEvent.click(within(section).getByRole('button', { name: /^Open combat pull Vigilant Protector/ }));
    expect(api.quickOverview).toHaveBeenLastCalledWith(LOG_ID, 7, { startMs: null, endMs: null, attribution: 'reattributed', includeOverkill: false, deathCutoff: null });
  });

  it('a log with only combat pulls shows them instead of the empty state', async () => {
    vi.mocked(api.openLog).mockResolvedValue({ ...LOG, fights: [trash(1, 'Vile Fin Minor Oracle', 0, 'kill', 11_800)] });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: /^WoWCombatLog/ }));
    const toggle = await screen.findByRole('button', { name: /^Combat pulls/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    const section = await screen.findByRole('region', { name: 'Combat pulls' });
    expect(within(section).getByRole('button', { name: /^Open combat pull Vile Fin Minor Oracle/ })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'No pulls' })).not.toBeInTheDocument();
  });
});

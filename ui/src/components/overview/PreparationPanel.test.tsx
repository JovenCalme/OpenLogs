import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PreparationSnapshot } from '../../api/types';
import { initialState, useApp } from '../../store';
import { overviewFixture } from '../../test/overviewFixture';
import { runLogFixture } from '../../test/runFixture';
import { PlayerOpeningBuffs, PreparationOverview, PreparationPanel, usePreparation } from './PreparationPanel';
import { inspectPreparation, preparationRows } from './preparationModel';

vi.mock('../../api/client', () => ({ api: {} }));
beforeEach(() => useApp.setState({ ...initialState(), log: { ...runLogFixture, dataGame: 'forever', game: { kind: 'forever' } } }));

const ready: PreparationSnapshot = {
  player: 1, atMs: 1, auraIds: [17626, 1248422],
  weapons: [{ itemId: 18048, slot: 'mainHand', temporaryEnchantId: 2627 }], intervals: [],
};
const late: PreparationSnapshot = {
  player: 2, atMs: 0, auraIds: [17539], weapons: [],
  intervals: [
    { spellId: 17539, startMs: 0, endMs: 70_000 },
    { spellId: 17539, startMs: 40_000, endMs: 80_000 },
    { spellId: 1249520, startMs: 10_000, endMs: 100_000 },
  ],
};
const unknown: PreparationSnapshot = { player: 3, atMs: null, auraIds: null, weapons: null, intervals: [] };
const overview = { ...overviewFixture, preparation: [{ durationMs: 100_000, players: [ready, late, unknown] }] };

it('keeps snapshot-only food, ignores other games and does not assume full coverage', () => {
  const [a, b, c] = preparationRows(overview, 'forever')[0];
  expect(a.effects.food[0]).toMatchObject({ opening: true, coverage: undefined });
  expect(a.checks).toMatchObject({ flask: 'present', elixir: 'absent', food: 'present', weapon: 'present' });
  expect(a.effects.weapon[0].name).toBe('巫师之油');
  expect(b.effects.elixir[0]).toMatchObject({ coverage: 80, lostMs: 80_000 });
  expect(b.effects.elixir[0].seenAgainAtMs).toBeUndefined();
  expect(b.effects.food[0]).toMatchObject({ opening: false, firstMs: 10_000, coverage: 90 });
  expect(b.checks).toMatchObject({ flask: 'absent', elixir: 'present' });
  expect(b.checks.food).toBe('absent');
  expect(c.unknown).toBe(true);
  expect(c.missing).toBe(false);
  expect(preparationRows(overview, 'retail')[0][0].effects.food).toHaveLength(0);
});

it('retains a retail opening snapshot even if its first observed interval starts later', () => {
  const result = inspectPreparation(overview.players[0], { ...ready, auraIds: [1235108],
    intervals: [{ spellId: 1235108, startMs: 6951, endMs: 90_000 }],
    weapons: [{ itemId: 268213, slot: 'mainHand', temporaryEnchantId: 8052 }],
  }, 90_000, 'retail');
  expect(result.effects.flask[0]).toMatchObject({ opening: true, coverage: undefined, seenAgainAtMs: 6951, name: '魔导师合剂' });
  expect(result.effects.weapon[0].name).toBe('萨拉斯凤凰之油');
});

it('keeps the opening flask when combat records show a gap or a different flask', () => {
  const snapshot = {
    ...ready, priorFlask: 1293741, auraIds: [17626],
    intervals: [
      { spellId: 17626, startMs: 0, endMs: 20_000 },
      { spellId: 17626, startMs: 30_000, endMs: 65_000 },
      { spellId: 1293742, startMs: 70_000, endMs: 100_000 },
    ],
  };
  const report = inspectPreparation(overview.players[0], snapshot, 100_000, 'forever');
  expect(report.checks.flask).toBe('present');
  expect(report.effects.flask).toMatchObject([
    { spellId: 17626, opening: true, firstMs: 0, lostMs: 20_000, seenAgainAtMs: 30_000, coverage: 55 },
    { spellId: 1293742, opening: false, firstMs: 70_000, seenAgainAtMs: undefined },
  ]);

  render(<PreparationOverview overview={{ ...overview, preparation: [{ durationMs: 100_000, players: [snapshot] }] }} />);
  expect(screen.getByText('Ended at 0:20')).toBeInTheDocument();
  expect(screen.getByText('Seen again at 0:30')).toBeInTheDocument();
  expect(screen.getByText('Applied at 1:10')).toBeInTheDocument();
});

it('keeps a zero-start lane as positive evidence but does not infer absence from missing snapshots', () => {
  const row = inspectPreparation(overview.players[0], { ...unknown, intervals: [
    { spellId: 17539, startMs: 0, endMs: 50_000 },
    { spellId: 17539, startMs: 50_000, endMs: 100_000 },
    { spellId: 17534, startMs: 0, endMs: 500 },
  ] }, 100_000, 'forever');
  expect(row.effects.elixir).toHaveLength(1);
  expect(row.effects.elixir[0].coverage).toBe(100);
  expect(row.checks).toMatchObject({ flask: 'unknown', elixir: 'present', food: 'unknown', weapon: 'unknown' });
  expect(row.lost).toBe(false);
  expect(row.missing).toBe(false);
});

it('filters the actual affected players and provides an opening tooltip', async () => {
  render(<PreparationOverview overview={overview} />);
  const user = userEvent.setup();
  await user.hover(screen.getAllByText('Well Fed', { exact: true, selector: '.prep-buff > span' })[0].closest('.prep-buff')!);
  expect(screen.getByText('Buff ID 1248422')).toBeInTheDocument();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Filter missing buffs' }), 'food');
  expect(screen.getByText('Pyrrin')).toBeInTheDocument();
  expect(screen.queryByText('Wendel')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Not detected at pull 2' }));
  expect(screen.getByText('Pyrrin')).toBeInTheDocument();
  expect(screen.queryByText('Wendel')).toBeNull();
  expect(screen.getByText('Ended at 1:20')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Insufficient data 2' }));
  expect(screen.getByText('Wendel')).toBeInTheDocument();
  await user.type(screen.getByRole('searchbox'), 'wend');
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
});

it('uses player-pulls for diagnosis without carrying an absent player into another fight', () => {
  function Diagnosis() {
    const report = usePreparation({ ...overview, preparation: [...overview.preparation, { durationMs: 10_000, players: [ready] }] });
    return report && <PreparationPanel report={report} diagnosis />;
  }
  render(<Diagnosis />);
  expect(screen.getByText(/Before pulling, check Elixir ×2 · Flask ×1 · Food ×1/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All 4' })).toBeInTheDocument();
});

it('counts and filters Forever flask and elixir gaps independently', async () => {
  render(<PreparationOverview overview={overview} />);
  expect(screen.getByText('Flask', { selector: '.prep-stats span' })).toHaveTextContent('Flask 1/2');
  expect(screen.getByText('Elixir', { selector: '.prep-stats span' })).toHaveTextContent('Elixir 1/2');
  expect(screen.queryByText(/Flask or elixir/)).toBeNull();
  const cells = within(screen.getByRole('row', { name: /Edrin/ })).getAllByRole('cell');
  expect(cells[1]).toHaveTextContent('Not detected');
  expect(cells[1]).not.toHaveTextContent('—');

  const filter = screen.getByRole('combobox', { name: 'Filter missing buffs' });
  await userEvent.selectOptions(filter, 'flask');
  expect(screen.getByText('Pyrrin')).toBeInTheDocument();
  expect(screen.queryByText('Edrin')).toBeNull();
  expect(screen.queryByText('Wendel')).toBeNull();
  await userEvent.selectOptions(filter, 'elixir');
  expect(screen.getByText('Edrin')).toBeInTheDocument();
  expect(screen.queryByText('Pyrrin')).toBeNull();
});

it.each([
  [[], 0, 'Not detected at pull'],
  [null, null, 'Insufficient data'],
] as const)('labels a combat-only Forever elixir separately from opening evidence (%j)', (auraIds, atMs, label) => {
  const player = { ...ready, auraIds: auraIds === null ? null : [...auraIds], atMs, intervals: [
    { spellId: 17539, startMs: 10_000, endMs: 100_000 },
  ] };
  const focused = { ...overview, preparation: [{ durationMs: 100_000, players: [player] }] };
  useApp.setState({
    overview: focused, view: { kind: 'fight', fightIndex: 1 },
    filters: { ...initialState().filters, own: [{ kind: 'player', actorId: 1 }] },
  });
  render(<><PreparationOverview overview={focused} /><PlayerOpeningBuffs /></>);
  const groupCell = within(screen.getByRole('row', { name: /Edrin/ })).getAllByRole('cell')[1];
  expect(within(groupCell).getByText(label)).toBeInTheDocument();
  expect(within(groupCell).getByText('Applied at 0:10')).toBeInTheDocument();
  const personalElixir = screen.getByText('Elixir', { selector: '.prep-opening span' }).parentElement!;
  expect(within(personalElixir).getByText(label)).toBeInTheDocument();
  expect(within(personalElixir).getByText('Applied at 0:10')).toBeInTheDocument();
  expect(screen.getByText('Flask', { selector: '.prep-opening span' })).toBeInTheDocument();
});

it('uses Titan snapshots for the roster, diagnostics and weapon tooltip without guessing a feast', async () => {
  useApp.setState({ log: { ...runLogFixture, dataGame: 'titan', game: { kind: 'titan' } } });
  const titan: PreparationSnapshot = {
    ...ready, auraIds: [53758, 57399], weapons: [{ slot: 'mainHand', itemId: 1, temporaryEnchantId: 3266 }],
    intervals: [{ spellId: 53758, startMs: 0, endMs: 75_000 }],
  };
  const pull = { ...overviewFixture, preparation: [{ durationMs: 100_000, players: [titan, unknown] }] };
  const [tank, absent] = preparationRows(pull, 'titan')[0];
  expect(tank.effects.food[0]).toMatchObject({ name: '进食充分', opening: true });
  expect(tank.effects.food[0].itemId).toBeUndefined();
  expect(tank.effects.flask[0]).toMatchObject({ name: '石血合剂', coverage: 75, lostMs: 75_000 });
  expect(tank.effects.weapon[0].name).toBe('正义武器涂层');
  expect(tank.missing).toBe(false);
  expect(absent.missing).toBe(false);
  expect(absent.unknown).toBe(true);
  const { container } = render(<PreparationOverview overview={pull} />);
  expect(screen.getByRole('button', { name: 'Not detected at pull 0' })).toBeInTheDocument();
  expect(screen.getByText('Flask or elixir', { selector: '.prep-stats span' })).toHaveTextContent('1/1');
  expect(screen.getByRole('button', { name: 'Lapsed 1' })).toBeInTheDocument();
  const coating = Array.from(container.querySelectorAll('.prep-buff')).find(node => node.textContent?.includes('Righteous Weapon Coating'));
  await userEvent.hover(coating!);
  expect(screen.getByText('Temporary enchant ID 3266')).toBeInTheDocument();
  expect(screen.getByText('Item ID 34539')).toBeInTheDocument();
});

it('reads Pandaria class effects without requiring a shaman imbue on every weapon', () => {
  const player = overview.players[0];
  const snap: PreparationSnapshot = {
    ...ready, auraIds: [104277, 105691], weapons: [{ slot: 'mainHand', itemId: 1, temporaryEnchantId: 0 }],
  };
  const mage = inspectPreparation({ ...player, classId: 8 }, snap, 90_000, 'pandaria');
  expect(mage.effects.flask[0].name).toBe('暖阳合剂');
  expect(mage.effects.food[0].opening).toBe(true);
  expect(mage.checks.weapon).toBe('optional');
  expect(mage.missing).toBe(false);
  const shaman = { ...player, classId: 7 };
  expect(inspectPreparation(shaman, snap, 90_000, 'pandaria').checks.weapon).toBe('absent');
  expect(inspectPreparation(shaman, unknown, 90_000, 'pandaria').checks.weapon).toBe('unknown');
  const imbued = inspectPreparation(shaman, { ...snap,
    weapons: [{ slot: 'mainHand', itemId: 1, temporaryEnchantId: 3345 }],
  }, 90_000, 'pandaria');
  expect(imbued.effects.weapon[0].name).toContain('大地生命');
  expect(imbued.checks.weapon).toBe('present');
  const rogue = inspectPreparation({ ...player, classId: 4 }, { ...snap, auraIds: [...snap.auraIds!, 2823] }, 90_000, 'pandaria');
  expect(rogue.checks.weapon).toBe('present');
  expect(rogue.effects.weapon[0].spellId).toBe(2823);
});

it('keeps prior Forever flask evidence separate from food and measured uptime', () => {
  const player = overview.players[0];
  const bear = { ...ready, priorFlask: 1293742, auraIds: [417051, 1223242, 1223246, 1328613] };
  const second = inspectPreparation(player, bear, 232711, 'forever');
  expect(second.effects.flask).toMatchObject([{ name: '自然精确合剂', opening: true, fromEarlierLog: true }]);
  expect(second.effects.flask[0].coverage).toBeUndefined();
  expect(second.checks).toMatchObject({ flask: 'present', elixir: 'absent', food: 'absent' });
  const first = inspectPreparation(player, { ...bear, auraIds: [...bear.auraIds, 1248406, 1243969] }, 101595, 'forever');
  expect(first.effects.food).toHaveLength(1);
  expect(first.checks.food).toBe('present');
  expect(inspectPreparation(player, bear, 232711, 'pandaria').effects.flask).toEqual([]);
  expect(inspectPreparation(player, { ...bear, auraIds: [17626] }, 232711, 'forever').effects.flask.map(f => f.spellId)).toEqual([17626]);
  expect(inspectPreparation(player, { ...bear, priorFlask: 1293740 }, 232711, 'forever').effects.flask[0].name).toBe('自然精准合剂');
});

it.each([
  [1293740, 274273, '自然精准合剂'],
  [1293741, 274274, '自然侵攻合剂'],
  [1293742, 274275, '自然精确合剂'],
  [1293743, 274276, '自然迅捷合剂'],
] as const)('resolves Forever %i in both direct and earlier evidence', (spellId, itemId, name) => {
  for (const proof of [{ auraIds: [spellId] }, { auraIds: [], priorFlask: spellId }]) {
    const row = inspectPreparation(overview.players[0], { ...ready, ...proof }, 232711, 'forever');
    expect(row.effects.flask).toMatchObject([{ name, spellId, itemId, opening: true }]);
    expect(row.checks.flask).toBe('present');
    expect(row.effects.flask[0].coverage).toBeUndefined();
  }
});

it('keeps simultaneous Forever elixirs without counting snapshots or refreshed effects twice', () => {
  const snapshot = { ...ready, priorTimedBuffs: [1250920, 1250948, 1250920, 17539, 17540], auraIds: [17539],
    intervals: [{ spellId: 1250948, startMs: 23000, endMs: 90000 }] };
  const row = inspectPreparation(overview.players[0], snapshot, 90000, 'forever');
  expect(row.effects.elixir.map(e => e.spellId).sort((a, b) => a! - b!)).toEqual([17539, 1250920, 1250948]);
  expect(row.effects.elixir.every(e => e.opening && e.coverage == null)).toBe(true);
  expect(row.effects.elixir.filter(e => e.fromEarlierLog)).toHaveLength(2);
  expect(row.effects.elixir.find(e => e.spellId === 1250948)).toMatchObject({ firstMs: 0, seenAgainAtMs: 23_000 });
  expect(inspectPreparation(overview.players[0], { ...snapshot, auraIds: [], intervals: [] }, 90000, 'retail').effects.elixir).toEqual([]);
});

it('shows special supplies without satisfying the regular Forever meal or elixir checks', () => {
  const row = inspectPreparation(overview.players[0], {
    ...ready, auraIds: [], priorTimedBuffs: [10667, 10668, 10669, 10692, 10693, 11371, 1245249, 15852, 25804],
  }, 90000, 'forever');
  expect(row.effects.other.map(x => x.spellId)).toEqual([10667, 10668, 10669, 10692, 10693, 11371, 1245249]);
  expect(row.effects.food.map(x => x.name)).toEqual(['龙息红椒', '黑标美味朗姆酒']);
  expect(row.checks).toMatchObject({ food: 'absent', flask: 'absent', elixir: 'absent' });
});

it('counts Forever Juju buffs alongside a flask and names the mana oil recorded in Hyjal', () => {
  const row = inspectPreparation(overview.players[0], {
    ...ready, auraIds: [17628, 16323], priorTimedBuffs: [16323, 16329],
    weapons: [{ itemId: 13360, slot: 'mainHand', temporaryEnchantId: 2625 }],
  }, 90000, 'forever');
  expect(row.effects.flask).toMatchObject([{ itemId: 13512 }]);
  expect(row.effects.elixir.map(x => x.itemId)).toEqual([12451, 12460]);
  expect(row.effects.weapon[0]).toMatchObject({ name: '次级法力之油', itemId: 20747 });
  expect(row.checks).toMatchObject({ flask: 'present', elixir: 'present' });
});

it.each([
  [[17538, 16323, 17038], true],
  [[17538, 11405], true],
  [[1250986, 11334], true],
  [[1250986, 17538], false],
] as const)('matches the complete opening stat pair in the Forever guide (%j)', (ids, complete) => {
  function Diagnosis() {
    const report = usePreparation({ ...overview,
      players: [{ ...overview.players[0], actorId: 1, classToken: 'ROGUE', role: 'damage' }],
      preparation: [{ durationMs: 100000, players: [{ ...ready, auraIds: [...ids],
        intervals: [{ spellId: 11334, startMs: 5000, endMs: 80000 }] }] }],
    });
    return report && <PreparationPanel report={report} diagnosis />;
  }
  render(<Diagnosis />);
  expect(screen.getByText('Elixir combinations')).toBeInTheDocument();
  expect(screen.getByText(/^Stat combinations/).textContent).toBe(complete ? 'Stat combinations ✓' : 'Stat combinations');
});

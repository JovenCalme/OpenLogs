import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FightRow, PullSet, SetInterrupts } from '../../api/types';
import { initialState, useApp } from '../../store';
import { compareLogFixture } from '../../test/compareFixture';
import { interruptsReportFixture } from '../../test/reportFixtures';
import { InterruptsTab, RaidKickTable } from './InterruptsTab';

vi.mock('../../api/client', () => ({ api: {} }));

beforeEach(() => {
  useApp.setState({ ...initialState(), tab: 'interrupts', filterOptions: vi.fn(async () => []) });
});

const head = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('columnheader').map((h) => h.textContent);
const rows = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row').slice(1).map((r) => r.textContent);

describe('InterruptsTab', () => {
  it('lists interrupters and dispellers in their own tables, and the interrupts and dispels in time order', () => {
    render(<InterruptsTab report={interruptsReportFixture} />);
    const interrupters = within(screen.getByRole('table', { name: 'Interrupts by player' }));
    const dispellers = within(screen.getByRole('table', { name: 'Dispels by player' }));
    expect(interrupters.getAllByRole('img', { name: 'DPS' })).toHaveLength(2);
    expect(dispellers.getByRole('img', { name: 'Healers' })).toHaveTextContent('Healers');
    expect(rows('Interrupts by player')).toEqual(['FaelanDPS1', 'WendelDPS1']);
    expect(rows('Dispels by player')).toEqual(['PyrrinHealers1']);
    const kicks = within(screen.getByRole('table', { name: 'Interrupts' })).getAllByRole('row').slice(1);
    expect(kicks.map((r) => r.textContent)).toEqual(["0:12FaelanCounterspellUla'tekVenom Bolt", "0:30WendelPummelUla'tekVenom Bolt"]);
    expect(within(screen.getByRole('table', { name: 'Dispels' })).getAllByRole('row')[1]).toHaveTextContent('0:20PyrrinPurifyWendelToxic Spores');
  });

  it('says nobody interrupted, not that the filters match nothing, when a filter only matches dispels', () => {
    useApp.setState({ filters: { ...initialState().filters, own: [{ kind: 'player', actorId: 2 }] } });
    render(<InterruptsTab report={{ ...interruptsReportFixture, interruptRows: [], interrupts: [], missed: [] }} />);
    const interrupters = within(screen.getByRole('region', { name: 'Interrupts by player' }));
    expect(interrupters.getByText('Nobody interrupted in this range.')).toBeInTheDocument();
    expect(interrupters.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    expect(rows('Dispels by player')).toEqual(['PyrrinHealers1']);
  });

  it('leaves narrowed dimensions out of the logs', () => {
    useApp.setState({ filters: { ...initialState().filters, own: [{ kind: 'player', actorId: 4 }], ability: [{ kind: 'id', spellId: 5 }] } });
    const faelan = interruptsReportFixture.interrupts.slice(0, 1);
    render(<InterruptsTab report={{ ...interruptsReportFixture, group: 'target', interrupts: faelan, dispels: [], missed: [] }} />);
    expect(head('Interrupts')).toEqual(['Time', 'Spell', 'Target']);
  });

  it('a_sets_kicks_are_listed_under_their_pull', () => {
    const [WIPE] = compareLogFixture.fights;
    const fights: FightRow[] = [1, 2, 3].map((index) => ({ ...WIPE, index, durationMs: 100_000 }));
    const set: PullSet = { kind: 'all', encounterId: WIPE.encounterId, difficulty: WIPE.difficulty, fights: [1, 2, 3] };
    useApp.setState({ log: { ...compareLogFixture, fights }, view: { kind: 'set', set } });
    const [faelan, wendel] = interruptsReportFixture.interrupts;
    const pull = (fightIndex: number, interrupts: SetInterrupts['interrupts']) => ({ fightIndex, durationMs: 100_000, interrupts, dispels: [], missed: [] });
    const report: SetInterrupts = {
      ...interruptsReportFixture,
      interrupts: [],
      dispels: [],
      missed: [],
      pulls: [pull(1, [faelan]), pull(2, []), pull(3, [wendel])],
    };
    render(<InterruptsTab report={report} />);
    const log = within(screen.getByRole('region', { name: /^Interrupts \d/ }));
    expect(log.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(['Pull #1', 'Pull #3']);
    const entries = (n: number) => {
      const group = within(log.getByRole('group', { name: `Pull #${n}` }));
      expect(group.getByText(`#${n}`)).toBeInTheDocument();
      return within(group.getByRole('table', { name: `Interrupts, Pull #${n}` })).getAllByRole('row').slice(1).map((row) => row.textContent);
    };
    expect(entries(1)).toEqual(["0:12FaelanCounterspellUla'tekVenom Bolt"]);
    expect(entries(3)).toEqual(["0:30WendelPummelUla'tekVenom Bolt"]);
  });
});

it('reuses the columns and counts the set events in each standalone ranking', () => {
  useApp.setState({ filters: { ...initialState().filters, perspective: 'enemy' } });
  const report: SetInterrupts = {
    ...interruptsReportFixture,
    roster: interruptsReportFixture.roster.map((player) => player.name === 'Wendel' ? { ...player, role: 'tank' } : player),
    interrupts: [],
    dispels: [],
    missed: [],
    pulls: [{
      fightIndex: 1,
      durationMs: 100_000,
      interrupts: interruptsReportFixture.interrupts,
      dispels: interruptsReportFixture.dispels,
      missed: [],
    }],
  };
  const { rerender } = render(<RaidKickTable kind="interrupts" report={report} />);
  expect(head('Interrupts by player')).toEqual(['Role', 'Icon', 'Source', 'Interrupts']);
  expect(rows('Interrupts by player')).toEqual(['DPSFaelan1', 'TanksWendel1']);
  expect(screen.getByRole('img', { name: 'DPS' })).toHaveTextContent('DPS');
  expect(screen.getByRole('img', { name: 'Tanks' })).toHaveTextContent('Tanks');
  expect(screen.getByRole('region', { name: 'Interrupts by player' })).toHaveTextContent('2 interrupts');
  expect(screen.queryByRole('button')).toBeNull();

  rerender(<RaidKickTable kind="dispels" report={report} />);
  expect(rows('Dispels by player')).toEqual(['HealersPyrrin1']);
  expect(screen.getByRole('img', { name: 'Healers' })).toHaveTextContent('Healers');
  expect(screen.getByRole('region', { name: 'Dispels by player' })).toHaveTextContent('1 dispel');
  expect(screen.queryByRole('table', { name: 'Interrupts by player' })).toBeNull();
});

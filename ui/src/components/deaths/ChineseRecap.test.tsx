import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, afterAll, expect, it, vi } from 'vitest';
import { initialState, useApp } from '../../store';
import { overviewFixture } from '../../test/overviewFixture';
import { recapFixture } from '../../test/reportFixtures';
import { PlayerFocusChip } from '../filters/PlayerFocusChip';
import { DeathRecapView } from './DeathRecapView';
import { contextRows } from './recapModel';

import { setCurrentLog } from '../../currentGame';
import { consumableName } from '../overview/consumableModel';

afterEach(() => setCurrentLog(null));

const previous = vi.hoisted(() => {
  const lang = document.documentElement.lang;
  document.documentElement.lang = 'zh-CN';
  vi.resetModules();
  return lang;
});
vi.mock('../../api/client', () => ({ api: {} }));
afterAll(() => {
  document.documentElement.lang = previous;
  vi.resetModules();
});

it('localizes the selected specialization and the player picker', async () => {
  const players = overviewFixture.players.map(p => p.actorId === 4 ? { ...p, specName: 'Feral Combat Druid' } : p);
  useApp.setState({ ...initialState(), view: { kind: 'fight', fightIndex: 0 }, overview: { ...overviewFixture, players },
    filters: { ...initialState().filters, own: [{ kind: 'player', actorId: 4 }] } });
  const { container } = render(<PlayerFocusChip />);
  expect(screen.getByText('野性战斗德鲁伊')).toBeInTheDocument();
  await userEvent.click(container.querySelector<HTMLButtonElement>('button[aria-expanded]')!);
  expect(within(screen.getByRole('dialog')).getByText('野性战斗德鲁伊')).toBeInTheDocument();
  expect(screen.queryByText('Feral Combat Druid')).toBeNull();
});

it('does not offer retail placeholder tooltips for unused Forever potions', () => {
  setCurrentLog({ dataGame: 'forever' });
  const report = { ...recapFixture, spells: { ...recapFixture.spells, 1295247: { name: 'Concentrated Silvermoon Health Potion' } } };
  const recap = { ...report.deaths[0], context: [
    { item: 'health_potion', spellId: 1295247, state: 'available', t: null },
    { item: 'combat_potion', spellId: 1236994, state: 'available', t: null },
  ] } satisfies typeof report.deaths[number];
  const { container } = render(<DeathRecapView report={report} recap={recap} />);
  const list = within(screen.getByRole('list', { name: '消耗品' }));
  expect(list.getByText('治疗药水')).toBeInTheDocument();
  expect(list.getByText('战斗药水')).toBeInTheDocument();
  expect(list.getAllByText('未使用')).toHaveLength(2);
  expect(container.querySelector('.ctx-row[data-spell-id]')).toBeNull();
  expect(container.textContent).not.toMatch(/Silvermoon|Recklessness/);
});

it('keeps logged Chinese names and uses a category for unresolved English items', () => {
  const { consumables } = contextRows({ ...recapFixture.deaths[0], context: [
    { item: 'healthstone', spellId: 6262, state: 'used', t: 100 },
    { item: 'combat_potion', spellId: 1236994, state: 'on_cooldown', t: 110 },
  ] }, id => id === 6262 ? '初级治疗石' : 'Potion of Recklessness');
  expect(consumables.map(row => [row.name, row.spellId])).toEqual([['初级治疗石', 6262], ['战斗药水', 1236994]]);
});

it('reads the active game even when a spell ID is shared', () => {
  setCurrentLog({ dataGame: 'forever' });
  expect(consumableName('healthstone', 6262, '')).toBe('初级治疗石');
  expect(consumableName('mana_potion', 11903, '恢复法力')).toBe('强效法力药水');
  expect(consumableName('mana_potion', 17531, '恢复法力')).toBe('法力药水');
  setCurrentLog({ dataGame: 'retail' });
  expect(consumableName('healthstone', 6262, '')).toBe('治疗石');
  expect(consumableName('health_potion', 1295247, '')).toBe('浓缩银月城生命药水');
  expect(consumableName('combat_potion', 1236994, '')).toBe('鲁莽药水');
  setCurrentLog({ dataGame: 'forever' });
  expect(consumableName('combat_potion', 1236994, 'Potion of Recklessness')).toBe('战斗药水');
});

it('shows a shared cooldown without inventing a use or a melee tooltip', () => {
  const lookup = vi.fn(() => '近战攻击');
  const { consumables } = contextRows({ ...recapFixture.deaths[0], context: [
    { item: 'health_potion', spellId: 0, state: 'on_cooldown', t: 100 },
  ] }, lookup);
  expect(consumables[0]).toMatchObject({ name: '治疗药水', spellId: null, state: '冷却中' });
  expect(lookup).not.toHaveBeenCalled();
});

import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, useApp } from '../../store';
import { overviewFixture } from '../../test/overviewFixture';
import { ConsumablesPanel } from './ConsumablesPanel';

vi.mock('../../api/client', () => ({ api: {} }));

beforeEach(() => useApp.setState(initialState()));

describe('ConsumablesPanel', () => {
  it('keeps a Dark Rune and a mana potion in one cell with distinct use times', () => {
    render(<ConsumablesPanel overview={{
      ...overviewFixture,
      spells: { ...overviewFixture.spells, 27869: { name: 'Dark Rune' }, 17531: { name: 'Restore Mana' } },
      consumables: [
        { player: 2, t: 40_000, spellId: 17531, kind: 'mana_potion' },
        { player: 2, t: 65_000, spellId: 27869, kind: 'mana_potion' },
      ],
    }} />);
    const table = within(screen.getAllByRole('table')[0]);
    expect(table.getByRole('columnheader', { name: 'Mana potion' })).toBeInTheDocument();
    const cells = within(table.getByRole('row', { name: /Pyrrin/ })).getAllByRole('cell');
    expect(cells).toHaveLength(4);
    expect(within(cells[3]).getByTitle('Restore Mana')).toHaveTextContent('0:40');
    expect(within(cells[3]).getByTitle('Dark Rune')).toHaveTextContent('1:05');
  });

  it('splits the roster into two tables and flags a missing combat potion only over the whole pull', () => {
    render(<ConsumablesPanel overview={overviewFixture} />);
    const tables = screen.getAllByRole('table');
    const names = (table: HTMLElement) => within(table).getAllByRole('rowheader')
      .map(cell => cell.querySelector('.player-name-text')?.textContent);
    expect(tables.map(names)).toEqual([
      ['Edrin', 'Pyrrin'],
      ['Faelan', 'Wendel'],
    ]);
    for (const [name, role] of [['Edrin', 'Tanks'], ['Pyrrin', 'Healers'], ['Faelan', 'DPS'], ['Wendel', 'DPS']]) {
      const header = screen.getByRole('rowheader', { name: new RegExp(name) });
      expect(header.querySelector('.player-name')?.firstElementChild).toBe(within(header).getByRole('img', { name: role }));
    }
    const pyrrin = screen.getByRole('row', { name: /Pyrrin/ });
    expect(within(screen.getByRole('row', { name: /Wendel/ })).getByText('2:06')).toBeInTheDocument();
    expect(within(pyrrin).getByText('0 · missing')).toBeInTheDocument();

    act(() => useApp.setState({ range: { startMs: 180_000, endMs: 240_000 } }));
    expect(screen.queryByText('0 · missing')).not.toBeInTheDocument();
  });
});

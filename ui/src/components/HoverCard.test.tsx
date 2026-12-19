import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { GearCell } from './overview/SetupCells';
import { SpellHover } from './SpellHover';
import { SpellList } from './player/SpellList';
import { spellIcon } from '../icons';

vi.mock('./auras/AuraSpellCard', () => ({
  AuraSpellCard: ({ name, spellId }: { name: string; spellId: number }) => <span>{name} · {spellId}</span>,
}));

it('shows item level, enchants and gems on hover, closes on Escape and mouse leave', async () => {
  const user = userEvent.setup();
  const items = new Map([[71, { name: 'Helm', quality: 4, icon: null }], [72, { name: 'Ruby', quality: 3, icon: null }]]);
  const gear = [{ slot: 'head' as const, itemId: 71, itemLevel: 334, enchantIds: [5, 0, 0] as [number, number, number], gems: [{ itemId: 72, itemLevel: 1 }] }];
  render(<table><tbody><tr><GearCell game="retail" gear={gear} items={items} enchants={new Map([[5, { name: 'Speed', tier: 2 }]])} /></tr></tbody></table>);
  const item = screen.getByRole('listitem');
  await user.hover(item);
  expect(screen.getByRole('tooltip')).toHaveTextContent(/Helm.*334.*Speed.*T2.*Ruby/);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('tooltip')).toBeNull();
  await user.unhover(item);
  await user.hover(item);
  await user.unhover(item);
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('switches skills and clears the tooltip when its row disappears', async () => {
  const user = userEvent.setup();
  const lines = [{ name: 'Frostbolt', icon: spellIcon(116), amount: 1 }, { name: 'Fireball', icon: spellIcon(133), amount: 2 }];
  const { rerender } = render(<><SpellHover /><SpellList lines={lines} empty="" label="Damage" /></>);
  await user.hover(screen.getByText('Frostbolt'));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Frostbolt · 116');
  await user.hover(screen.getByText('Fireball'));
  expect(screen.getByRole('tooltip')).toHaveTextContent('Fireball · 133');
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('tooltip')).toBeNull();
  await user.hover(screen.getByText('Frostbolt'));
  rerender(<><SpellHover /></>);
  await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
});

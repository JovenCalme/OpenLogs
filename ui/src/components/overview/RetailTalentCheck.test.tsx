import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { PlayerRef } from '../../api/types';
import { RetailTalentCheck } from './RetailTalentCheck';
import { compareRetail } from './retailTalents';

vi.mock('./retailTalents', () => ({ compareRetail: vi.fn() }));
vi.mock('./useRetailBuilds', () => ({ useRetailBuilds: () => ({ date: '2026-12-21', status: 'bundled' }) }));
vi.mock('../player/overview/TalentTrees', () => ({
  TalentTrees: ({ layoutKey }: { layoutKey: number }) => <span>Reference tree {layoutKey}</span>,
}));

function player(actorId: number, name: string): PlayerRef {
  return {
    actorId, name, role: 'damage', specName: 'Frost Mage', specIcon: null, specId: 64, classId: 8, classToken: 'MAGE',
  };
}

it('identifies the logged key and reference range, then shows differences and copies the reference', async () => {
  const user = userEvent.setup();
  const clipboard = vi.spyOn(navigator.clipboard, 'writeText');
  vi.mocked(compareRetail).mockReturnValue({
    picks: [{ node: 1, entry: 11, rank: 1 }],
    hero: 'Spellslinger',
    code: 'example-import-code',
    popularity: '72%',
    url: 'https://www.archon.gg/wow/builds/frost/mage',
    changes: [{ name: 'Splintering Sorcery', actual: 0, expected: 1 }],
    points: 1,
  });
  render(<RetailTalentCheck players={[player(1, 'Amy')]} rows={new Map()} layouts={null}
    scope={{ kind: 'mythicPlus', level: 27, bracket: 'high' }} />);
  expect(screen.getByText('Logged key +27 · Archon reference High Keys (+25 and above)')).toBeInTheDocument();
  expect(screen.getByText('Archon snapshot 2026-12-21')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Amy' }));
  expect(screen.getAllByText('Spec & Hero popularity 72%')).toHaveLength(2);
  expect(screen.getByText('Splintering Sorcery')).toHaveTextContent('0 → 1');
  expect(screen.getByText('Reference tree 64')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Copy import code' }));
  expect(clipboard).toHaveBeenCalledWith('example-import-code');
  expect(screen.getByRole('status')).toHaveTextContent('Import code copied.');
  clipboard.mockRestore();
});

it('keeps references with an import code and shows unavailable recommendations separately', async () => {
  vi.mocked(compareRetail).mockImplementation((member) => member.actorId === 1 ? {
    picks: [], hero: 'Spellslinger', code: 'example-import-code', popularity: '',
    url: 'https://www.archon.gg/wow/builds/frost/mage', points: null, changes: null,
  } : undefined);
  render(<RetailTalentCheck players={[player(1, 'Amy'), player(2, 'Bo')]} rows={new Map()} layouts={null}
    scope={{ kind: 'raid', difficulty: 'heroic' }} />);
  expect(screen.getByText('Heroic raid reference')).toBeInTheDocument();
  expect(within(screen.getByRole('rowheader', { name: 'Bo' }).closest('tr')!).getByText(/No Archon build available/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Amy' }));
  expect(screen.getByRole('textbox', { name: 'Talent import code' })).toHaveValue('example-import-code');
  expect(screen.queryByText('Reference tree 64')).toBeNull();
  expect(screen.getAllByText('No rank comparison available')).toHaveLength(2);
});

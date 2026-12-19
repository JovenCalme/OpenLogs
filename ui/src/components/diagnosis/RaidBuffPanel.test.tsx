import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { RaidBuffPanel } from './RaidBuffPanel';

const raidBuffEvidence = vi.hoisted(() => vi.fn());
vi.mock('../../api/client', () => ({ api: { raidBuffEvidence } }));

it('loads selected retail pulls in order and separates the rule sets on a log change', async () => {
  raidBuffEvidence.mockResolvedValue({
    durationMs: 1000, casts: [{ spellId: 10614, source: 1 }], auras: [],
    players: [{ actor: 1, name: 'Lock', role: 'damage', classId: 9, alive: [[0,1000]], damage: [{ school: 4, amount: 90 }] }],
    bosses: [{ actor: 3, name: 'Boss', active: [[0,1000]], damageTaken: 90 }],
  });
  const view = render(<RaidBuffPanel key="a" logId="a" indices="5,8" game="retail" />);
  const brand = (await screen.findByText('Chaos Brand')).closest('details')!;
  expect(brand.querySelector('.buff-effect')).toHaveAttribute('data-spell-id', '1490');
  expect(view.container.querySelector('.buff-highlights [data-spell-id="1459"]')).toHaveAttribute('data-spell-name', 'Arcane Intellect');
  expect(brand.querySelector('.buff-effect img')).toHaveAttribute('src', 'spell/1490');
  expect(brand.querySelector('.buff-badge')).toHaveTextContent('Missing class');
  expect(brand).toHaveAttribute('data-tone', 'urgent');
  const lock = view.container.querySelector('.buff-targets .buff-identity')!;
  expect(lock).toHaveTextContent('Lock');
  expect(lock.querySelector('img')).toHaveAttribute('src', 'class/9');
  expect(lock).toHaveStyle({ color: 'var(--class-warlock)' });
  expect(view.container.querySelector('.buff-method')).not.toHaveAttribute('open');
  expect(raidBuffEvidence.mock.calls.map(c => c[1])).toEqual([5,8]);
  expect(raidBuffEvidence.mock.calls[0][2]).toContain(1490);
  expect(screen.queryByText('Blood Pact')).toBeNull();
  view.rerender(<RaidBuffPanel key="b" logId="b" indices="2" game="forever" />);
  expect(await screen.findByText('Blood Pact')).toBeInTheDocument();
  expect(screen.queryByText('Chaos Brand')).toBeNull();
  expect(view.container.querySelector('.buff-effect[data-spell-id="10614"]')).toHaveTextContent('Windfury Totem');
  expect(screen.getByText('Flametongue Totem').closest('details')).toHaveTextContent('Windfury Totem recorded');
  expect(raidBuffEvidence.mock.calls[2][2]).toContain(1311676);
});

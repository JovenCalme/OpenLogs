import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuraSpellCard } from './AuraSpellCard';
import { setCurrentLog } from '../../currentGame';

vi.unmock('../../icons');
vi.mock('../../i18n/i18n', async original => ({ ...await original<typeof import('../../i18n/i18n')>(), locale: 'zh-CN' }));
afterEach(() => vi.unstubAllGlobals());

it('renders a Titan player buff and its cast text from local data outside the raid catalogue', async () => {
  const build = '3.80.2.71312';
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/titan.json')) return Response.json({ build, encounters: {}, spells: {} });
    if (url.endsWith('/titan/spell-icons.json')) return Response.json({ build, spells: { 19506: 132329 } });
    if (url.endsWith('/titan-spell-tooltips.json')) return Response.json({
      build, game: 'titan', locale: 'zhCN', spells: {
        19506: { name: '强击光环', auraDescription: '攻击强度提高10%。', description: '使攻击强度提高10%，持续$d。', durationMs: -1 },
      },
    });
    return new Response('', { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  setCurrentLog({ dataGame: 'titan' });
  try {
    const card = render(<AuraSpellCard game="titan" spellId={19506} name="Trueshot Aura" buff />);
    await screen.findByText('攻击强度提高10%。');
    expect(screen.getByText('强击光环')).toBeVisible();
    await waitFor(() => expect(card.container.querySelector('img')).toHaveAttribute('src',
      '/game-data/classic-clients/titan/spell-icons/132329.png'));
    card.rerender(<AuraSpellCard game="titan" spellId={19506} name="Trueshot Aura" />);
    await screen.findByText('使攻击强度提高10%，持续至取消。');
    expect(fetch.mock.calls.every(([url]) => url.startsWith('/'))).toBe(true);
    card.unmount();
  } finally {
    setCurrentLog(null);
  }
});

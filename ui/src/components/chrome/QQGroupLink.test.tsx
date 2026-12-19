import { openUrl } from '@tauri-apps/plugin-opener';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { QQGroupLink } from './QQGroupLink';

vi.mock('../../build', () => ({ IN_DESKTOP_APP: true }));
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn() }));

it('opens the supplied QQ invitation in the system browser', async () => {
  const user = userEvent.setup();
  render(<QQGroupLink />);

  const link = screen.getByRole('link', { name: 'Join QQ group 1033067960' });
  expect(link).toHaveAttribute('href', 'https://qm.qq.com/q/CoVqXeqqVq');
  await user.click(link);
  expect(openUrl).toHaveBeenCalledWith('https://qm.qq.com/q/CoVqXeqqVq');
});

it('copies the group number and shows how to join', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText');
  render(<QQGroupLink />);

  await user.click(screen.getByRole('button', { name: 'Copy QQ group number 1033067960' }));
  expect(writeText).toHaveBeenCalledWith('1033067960');
  expect(screen.getByRole('status')).toHaveTextContent('Group number copied. Paste it into QQ search and apply to join.');
  writeText.mockRestore();
});

it('shows the group number when copying is unavailable', async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Clipboard denied'));
  render(<QQGroupLink />);

  await user.click(screen.getByRole('button', { name: 'Copy QQ group number 1033067960' }));
  expect(screen.getByRole('status')).toHaveTextContent('Search for 1033067960 in QQ and apply to join.');
  expect(screen.getByText('1033067960', { exact: true })).toBeInTheDocument();
  writeText.mockRestore();
});

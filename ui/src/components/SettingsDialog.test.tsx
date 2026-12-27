import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { api } from '../api/client';
import { browserDatabase } from '../api/db';
import { RELEASES_URL } from '../build';
import { gameDataManifest } from '../gameData';
import { initialState, useApp } from '../store';
import { gameDataFixture } from '../test/gameDataFixture';

vi.mock('../api/client', () => ({
  api: { recentLogs: vi.fn(), openLog: vi.fn(), addDirectoryLogs: vi.fn() },
}));
vi.mock('../gameData', () => ({ gameDataManifest: vi.fn() }));
const openUrl = vi.hoisted(() => vi.fn<typeof import('@tauri-apps/plugin-opener').openUrl>());
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl }));
const build = vi.hoisted(() => ({
  IS_WEBSITE: false,
  IN_DESKTOP_APP: false,
  WCL_ENABLED: false,
  APP_VERSION: '0.1.0-beta8',
  PRIVACY_NOTICE_URL: undefined as string | undefined,
  SOURCE_URL: 'https://example.test/openlogs',
}));
vi.mock('../build', async (importOriginal) => {
  const { RELEASES_URL, RELEASES_API_URL } = await importOriginal<typeof import('../build')>();
  return Object.assign(build, { RELEASES_URL, RELEASES_API_URL });
});

beforeEach(() => {
  build.IS_WEBSITE = false;
  build.IN_DESKTOP_APP = false;
  build.APP_VERSION = '0.1.0-beta8';
  build.PRIVACY_NOTICE_URL = undefined;
  vi.mocked(api.recentLogs).mockReset().mockResolvedValue([]);
  vi.mocked(api.addDirectoryLogs).mockReset().mockResolvedValue(undefined);
  vi.mocked(gameDataManifest).mockReset().mockResolvedValue(gameDataFixture);
  openUrl.mockReset().mockResolvedValue(undefined);
  localStorage.clear();
  useApp.setState(initialState());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openDialog() {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
  return screen.findByRole('dialog', { name: 'Settings' });
}

describe('Settings dialog', () => {
  it('switches all three languages without closing settings and remembers the selection', async () => {
    const dialog = await openDialog();
    const picker = within(dialog).getByRole('combobox', { name: 'Language' });
    try {
      for (const [lang, close] of [['zh-TW', '關閉'], ['zh-CN', '关闭'], ['en-US', 'Close']]) {
        await userEvent.selectOptions(picker, lang);
        expect(await within(dialog).findByRole('button', { name: close })).toBeVisible();
        expect(document.documentElement.lang).toBe(lang);
        expect(localStorage.getItem('openlogs.language')).toBe(lang);
        expect(document.querySelector('.topbar-actions select')).toHaveValue(lang);
      }
    } finally {
      localStorage.removeItem('openlogs.language');
    }
  });

  it('uses the native Windows folder picker and lists its logs even when WebView directory access is blocked', async () => {
    const name = 'WoWCombatLog-121426_211408.txt';
    const folder = 'C:\\Program Files\\魔兽世界\\_forever_\\Logs';
    const invoke = vi.fn().mockResolvedValueOnce({ id: 'folder', name: folder })
      .mockResolvedValueOnce([{ name, size: 350, lastModified: 123 }]);
    const webPicker = vi.fn().mockRejectedValue(new DOMException('Blocked', 'SecurityError'));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)');
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
    vi.stubGlobal('showDirectoryPicker', webPicker);
    vi.spyOn(browserDatabase, 'all').mockResolvedValue([]);
    vi.spyOn(browserDatabase, 'put').mockResolvedValue(undefined);
    const dialog = await openDialog();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose Forever log folder' }));
    expect(await within(dialog).findByText(folder)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh log list' }));
    await waitFor(() => expect(api.addDirectoryLogs).toHaveBeenCalledWith([
      expect.objectContaining({ fileName: name, directoryGame: 'forever', sizeBytes: 350 }),
    ]));
    expect(webPicker).not.toHaveBeenCalled();
    expect(invoke.mock.calls.map(([command]) => command)).toEqual(['log_folder_choose', 'log_folder_scan']);
  });

  it('keeps all client folders independently and scans them with a single refresh action', async () => {
    function directory(name: string, fileName: string) {
      return {
        name,
        requestPermission: async () => 'granted',
        async *values() { yield { name: fileName, kind: 'file', getFile: async () => new File(['log'], fileName) }; },
      };
    }
    const retail = directory('Retail Logs', 'WoWCombatLog-103126_131407.txt');
    const forever = directory('Forever Logs', 'WoWCombatLog-120926_200000.txt');
    const titan = directory('Titan Logs', 'WoWCombatLog-081426_184326.txt');
    const pandaria = directory('Pandaria Logs', 'WoWCombatLog-081526_184326.txt');
    const picker = vi.fn().mockResolvedValueOnce(retail).mockResolvedValueOnce(forever)
      .mockResolvedValueOnce(titan).mockResolvedValueOnce(pandaria);
    vi.stubGlobal('showDirectoryPicker', picker);
    vi.spyOn(browserDatabase, 'all').mockResolvedValue([]);
    const save = vi.spyOn(browserDatabase, 'put').mockResolvedValue(undefined);
    const clear = vi.spyOn(browserDatabase, 'delete').mockResolvedValue(undefined);
    const dialog = await openDialog();
    expect(dialog.querySelector('.log-game-titan .log-game-logo')).toHaveTextContent('W');
    expect(dialog.querySelector('.log-game-pandaria .log-game-logo')).toHaveTextContent('W');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose Retail log folder' }));
    expect(await within(dialog).findByText('Retail Logs')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose Forever log folder' }));
    expect(await within(dialog).findByText('Forever Logs')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose Titan Reforge log folder' }));
    expect(await within(dialog).findByText('Titan Logs')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose Mists of Pandaria Classic log folder' }));
    expect(await within(dialog).findByText('Pandaria Logs')).toBeInTheDocument();
    expect(picker.mock.calls.map(([options]) => options.id)).toEqual([
      'openlogs-retail', 'openlogs-forever', 'openlogs-titan', 'openlogs-pandaria',
    ]);
    expect(save.mock.calls.map(([store, setting]) => [store, setting])).toEqual([
      ['log-directories', expect.objectContaining({ game: 'retail', handle: retail })],
      ['log-directories', expect.objectContaining({ game: 'forever', handle: forever })],
      ['log-directories', expect.objectContaining({ game: 'titan', handle: titan })],
      ['log-directories', expect.objectContaining({ game: 'pandaria', handle: pandaria })],
    ]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Refresh log list' }));
    await waitFor(() => expect(api.addDirectoryLogs).toHaveBeenCalledWith([
      expect.objectContaining({ directoryGame: 'retail', fileName: 'WoWCombatLog-103126_131407.txt' }),
      expect.objectContaining({ directoryGame: 'forever', fileName: 'WoWCombatLog-120926_200000.txt' }),
      expect.objectContaining({ directoryGame: 'titan', fileName: 'WoWCombatLog-081426_184326.txt' }),
      expect.objectContaining({ directoryGame: 'pandaria', fileName: 'WoWCombatLog-081526_184326.txt' }),
    ]));

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear Titan Reforge log folder' }));
    expect(clear).toHaveBeenCalledWith('log-directories', 'titan');
    expect(screen.queryByText('Titan Logs')).not.toBeInTheDocument();
    expect(screen.getByText('Retail Logs')).toBeInTheDocument();
    expect(screen.getByText('Forever Logs')).toBeInTheDocument();
    expect(screen.getByText('Pandaria Logs')).toBeInTheDocument();
  });

  it('applies and remembers the chosen theme', async () => {
    const dialog = await openDialog();
    const theme = within(dialog).getByRole('combobox', { name: 'Theme' });
    expect(within(theme).getAllByRole('option')).toHaveLength(9);
    await userEvent.selectOptions(theme, 'kraken');
    expect(document.documentElement.dataset.theme).toBe('kraken');
    expect(localStorage.getItem('openlogs.theme')).toBe('kraken');
  });

  it('shows the game data the app ships with', async () => {
    const dialog = await openDialog();
    expect(await within(dialog).findByText('410,805 spells')).toBeInTheDocument();
    expect(within(dialog).getByText('From wago.tools as of Oct 11, 2026; updated with each release.')).toBeInTheDocument();
  });

  it('leaves out a table an older export does not have', async () => {
    vi.mocked(gameDataManifest).mockResolvedValue({ ...gameDataFixture, channelSpells: undefined });
    const dialog = await openDialog();
    expect(await within(dialog).findByText('410,805 spells')).toBeInTheDocument();
    expect(within(dialog).queryByText('Channel spells')).toBeNull();
  });

  describe('privacy', () => {
    it("links the deployment's privacy notice on the website", async () => {
      build.IS_WEBSITE = true;
      build.PRIVACY_NOTICE_URL = 'https://example.test/privacy';
      const dialog = await openDialog();
      expect(within(dialog).getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', 'https://example.test/privacy');
    });

    it('links no notice from a website build that names none', async () => {
      build.IS_WEBSITE = true;
      const dialog = await openDialog();
      expect(within(dialog).queryByRole('link', { name: 'Privacy notice' })).toBeNull();
    });
  });

  it('ignores an older update preference and remembers an explicit opt-in', async () => {
    build.IN_DESKTOP_APP = true;
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]'));
    vi.stubGlobal('fetch', fetchMock);
    localStorage.setItem('openlogs.updateCheck', 'true');
    useApp.setState(initialState());
    const dialog = await openDialog();
    const checkbox = within(dialog).getByRole('checkbox', { name: /Check for updates/ });
    expect(checkbox).not.toBeChecked();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(within(dialog).getByText('Version 0.1.0-beta8')).toBeInTheDocument();

    await userEvent.click(checkbox);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(initialState().updateCheck).toBe(true);

    await userEvent.click(checkbox);
    expect(initialState().updateCheck).toBe(false);
  });

  it('checks manually without opting into automatic checks and prevents a duplicate request while pending', async () => {
    build.IN_DESKTOP_APP = true;
    let respond!: (response: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { respond = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    const dialog = within(await openDialog());
    const button = dialog.getByRole('button', { name: 'Check now' });

    await userEvent.click(button);
    expect(dialog.getByRole('status')).toHaveTextContent('Checking for updates…');
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    respond(new Response('[]'));
    await dialog.findByText('You are running the latest version.');
    expect(button).toBeEnabled();
    expect(dialog.getByRole('checkbox', { name: /Check for updates/ })).not.toBeChecked();
    expect(initialState().updateCheck).toBe(false);
  });

  it('opens the release and its Windows installer even if the version was previously dismissed', async () => {
    build.IN_DESKTOP_APP = true;
    const url = `${RELEASES_URL}tag/v1.1.22`;
    const name = 'OpenLogs-1.1.22-zh-CN-x64-setup.exe';
    const download = `${RELEASES_URL}download/v1.1.22/${name}`;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([{
      tag_name: 'v1.1.22', html_url: url, draft: false,
      assets: [{ name, state: 'uploaded', browser_download_url: download }],
    }]))));
    useApp.setState({ dismissedUpdate: '1.1.22' });
    const dialog = within(await openDialog());
    await userEvent.click(dialog.getByRole('button', { name: 'Check now' }));
    await dialog.findByText('Version 1.1.22 is available. You are running 0.1.0-beta8.');
    await userEvent.click(dialog.getByRole('button', { name: 'View release' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(url));
    await userEvent.click(dialog.getByRole('button', { name: 'Download installer' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(download));
  });

  it('prioritizes the incremental update and keeps the full installer available', async () => {
    build.IN_DESKTOP_APP = true;
    build.APP_VERSION = '1.1.23';
    const tag = 'v1.1.24';
    const name = 'OpenLogs-1.1.24-from-1.1.23-zh-CN-x64-update.exe';
    const incremental = `${RELEASES_URL}download/${tag}/${name}`;
    const installer = `${RELEASES_URL}download/${tag}/OpenLogs-1.1.24-zh-CN-x64-setup.exe`;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([{
      tag_name: tag, html_url: `${RELEASES_URL}tag/${tag}`, draft: false, assets: [
        { name, state: 'uploaded', browser_download_url: incremental, size: 8_388_608 },
        { state: 'uploaded', browser_download_url: installer },
      ],
    }])));
    const dialog = within(await openDialog());
    await userEvent.click(dialog.getByRole('button', { name: 'Check now' }));
    const upgrade = await dialog.findByRole('button', { name: 'Download incremental update (8.0 MB)' });
    expect(upgrade).toHaveClass('btn-accent');
    expect(dialog.getByText('Run the downloaded update to install it.')).toBeInTheDocument();
    await userEvent.click(upgrade);
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(incremental));
    await userEvent.click(dialog.getByRole('button', { name: 'Download full installer' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(installer));
  });

  it('displays a retry and a GitHub release link when the update request fails', async () => {
    build.IN_DESKTOP_APP = true;
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('[]'));
    vi.stubGlobal('fetch', fetchMock);
    const dialog = within(await openDialog());
    const button = dialog.getByRole('button', { name: 'Check now' });
    await userEvent.click(button);
    await dialog.findByText('Could not check for updates. Try again or open the release page.');
    await userEvent.click(dialog.getByRole('button', { name: 'View release' }));
    await waitFor(() => expect(openUrl).toHaveBeenCalledWith(`${RELEASES_URL}latest`));
    await userEvent.click(button);
    await dialog.findByText('You are running the latest version.');
  });

  it('offers the source code on the website', async () => {
    build.IS_WEBSITE = true;
    const dialog = await openDialog();
    expect(within(dialog).getByRole('link', { name: 'Source code' })).toHaveAttribute('href', 'https://example.test/openlogs');
  });

  describe('UI size', () => {
    it('reads out the automatic and the resulting size', async () => {
      const dialog = await openDialog();
      expect(within(dialog).getByText('Auto 100% · now 100%')).toBeInTheDocument();
    });

    it('applies the chosen size', async () => {
      const dialog = await openDialog();
      fireEvent.change(within(dialog).getByRole('slider', { name: 'Adjustment' }), { target: { value: '110' } });
      expect(useApp.getState().uiSize).toBe(110);
      expect(within(dialog).getByText('Auto 100% · now 110%')).toBeInTheDocument();
    });

    it('lets the wheel scroll the dialog without changing the size', async () => {
      const dialog = await openDialog();
      const slider = within(dialog).getByRole('slider', { name: 'Adjustment' });
      expect(fireEvent.wheel(slider, { deltaY: 100 })).toBe(true);
      expect(fireEvent.wheel(slider, { deltaY: -100 })).toBe(true);
      expect(useApp.getState().uiSize).toBe(100);
    });

    it('ignores a horizontal wheel swipe', async () => {
      const dialog = await openDialog();
      const slider = within(dialog).getByRole('slider', { name: 'Adjustment' });
      expect(fireEvent.wheel(slider, { deltaX: 40, deltaY: 0 })).toBe(true);
      expect(useApp.getState().uiSize).toBe(100);
    });

    it('resets to 100', async () => {
      const dialog = await openDialog();
      const reset = within(dialog).getByRole('button', { name: 'Reset' });
      expect(reset).toBeDisabled();
      useApp.getState().setUiSize(90);
      await userEvent.click(reset);
      expect(useApp.getState().uiSize).toBe(100);
    });
  });
});

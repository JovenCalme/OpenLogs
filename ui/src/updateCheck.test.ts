import { afterEach, describe, expect, it, vi } from 'vitest';
import capability from '../../src-tauri/capabilities/default.json';
import tauriConfig from '../../src-tauri/tauri.conf.json';
import { RELEASES_API_URL, RELEASES_URL } from './build';
import { compareVersions, fetchUpdate, isUpdateShown, pickUpdate, type Release } from './updateCheck';

const release = (tag: string, extra: Partial<Release> = {}): Release => ({
  tag_name: tag,
  html_url: `${RELEASES_URL}tag/${tag}`,
  draft: false,
  ...extra,
});

describe('compareVersions', () => {
  it('orders numbered prereleases by number', () => {
    expect(compareVersions('0.1.0-beta10', '0.1.0-beta9')).toBeGreaterThan(0);
    expect(compareVersions('v0.1.0-beta8', '0.1.0-beta8')).toBe(0);
  });

  it('puts a release after its prereleases and before the next version', () => {
    expect(compareVersions('0.1.0', '0.1.0-beta8')).toBeGreaterThan(0);
    expect(compareVersions('0.1.1-beta1', '0.1.0')).toBeGreaterThan(0);
  });
});

describe('pickUpdate', () => {
  it('offers only the Chinese fork and respects GitHub prerelease flags even on numbered tags', () => {
    expect(RELEASES_API_URL).toBe('https://api.github.com/repos/JovenCalme/OpenLogs/releases?per_page=100');
    expect(pickUpdate([
      release('v1.1.22', { prerelease: true }),
      release('v1.1.23', { html_url: 'https://github.com/Shaydera/OpenLogs/releases/tag/v1.1.23' }),
      release('v1.1.24', { html_url: RELEASES_URL + 'tag/v1.1.20' }),
    ], '1.1.21')).toBeNull();
  });

  it('offers the uploaded x64 installer for that exact tag and keeps a release page fallback', () => {
    const tag = 'v1.1.22';
    const url = RELEASES_URL + 'tag/' + tag;
    const installer = RELEASES_URL + 'download/v1.1.22/OpenLogs-1.1.22-zh-CN-x64-setup.exe';
    const bad = [
      { state: 'uploaded', browser_download_url: installer.replace('JovenCalme', 'other') },
      { state: 'uploaded', browser_download_url: installer.replace('v1.1.22', 'v1.1.20') },
      { state: 'starter', browser_download_url: installer },
      { state: 'uploaded', browser_download_url: installer + '.sha256' },
    ];
    expect(pickUpdate([release(tag, { assets: bad })], '1.1.21')).toEqual({ version: '1.1.22', url });
    const assets = [...bad, { state: 'uploaded', browser_download_url: installer }];
    expect(pickUpdate([release(tag, { assets })], '1.1.21')).toEqual({ version: '1.1.22', url, downloadUrl: installer });
  });

  it('offers the newest release after the current one, in any order', () => {
    const releases = [release('v0.1.0-beta9'), release('v0.1.0-beta11'), release('v0.1.0-beta10'), release('v0.1.0-beta7')];
    expect(pickUpdate(releases, '0.1.0-beta8')).toEqual({ version: '0.1.0-beta11', url: `${RELEASES_URL}tag/v0.1.0-beta11` });
  });

  it('offers nothing when the current version is the newest', () => {
    expect(pickUpdate([release('v0.1.0-beta8'), release('v0.1.0-beta7')], '0.1.0-beta8')).toBeNull();
  });

  it('offers a stable release to someone on a prerelease', () => {
    expect(pickUpdate([release('v0.1.0')], '0.1.0-beta8')?.version).toBe('0.1.0');
  });

  it('offers no prerelease to someone on a stable version', () => {
    expect(pickUpdate([release('v0.2.0-beta1'), release('v0.1.1')], '0.1.0')?.version).toBe('0.1.1');
  });

  it('names the version without its build metadata', () => {
    expect(pickUpdate([release('v0.2.0+win')], '0.1.0')?.version).toBe('0.2.0');
  });

  it('skips drafts, odd tags and pages outside the releases', () => {
    const releases = [
      release('v0.2.0', { draft: true }),
      release('nightly'),
      release('v0.3.0', { html_url: 'https://example.test/v0.3.0' }),
    ];
    expect(pickUpdate(releases, '0.1.0')).toBeNull();
  });
});

describe('isUpdateShown', () => {
  const update = { version: '0.1.0-beta9', url: `${RELEASES_URL}tag/v0.1.0-beta9` };

  it('hides a closed version until a newer one comes out', () => {
    expect(isUpdateShown(update, null)).toBe(true);
    expect(isUpdateShown(update, '0.1.0-beta9')).toBe(false);
    expect(isUpdateShown({ ...update, version: '0.1.0-beta10' }, '0.1.0-beta9')).toBe(true);
  });
});

describe('fetchUpdate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shares an active request between settings and the timer, then retries after network failure', async () => {
    const mock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(Response.json([release('v1.1.22')]));
    vi.stubGlobal('fetch', mock);
    const results = await Promise.allSettled([fetchUpdate('1.1.21'), fetchUpdate('1.1.21')]);
    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected']);
    expect(mock).toHaveBeenCalledTimes(1);
    expect((await fetchUpdate('1.1.21'))?.version).toBe('1.1.22');
  });

  it('asks again with the last ETag and reuses the list GitHub reports unchanged', async () => {
    const list = JSON.stringify([release('v0.1.0-beta9')]);
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(list, { headers: { ETag: 'W/"one"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 304 }));
    vi.stubGlobal('fetch', fetchMock);

    expect((await fetchUpdate('0.1.0-beta8'))?.version).toBe('0.1.0-beta9');
    expect((await fetchUpdate('0.1.0-beta8'))?.version).toBe('0.1.0-beta9');
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('If-None-Match')).toBe('W/"one"');
  });
});

describe('desktop app permissions', () => {
  it('let the app reach the releases of SOURCE_URL, so a fork has to update them along with it', () => {
    const opener = capability.permissions.find((permission) => typeof permission === 'object' && permission.identifier === 'opener:allow-open-url');
    expect(opener).toMatchObject({ allow: expect.arrayContaining([{ url: `${RELEASES_URL}*` }]) });
    const apiOrigin = new URL(RELEASES_API_URL).origin;
    expect(tauriConfig.app.security.csp).toContain(apiOrigin);
    expect(tauriConfig.app.security.devCsp).toContain(apiOrigin);
  });
});

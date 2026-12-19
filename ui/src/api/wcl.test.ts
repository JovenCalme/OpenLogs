import { expect, it } from 'vitest';
import { parseWclRef, readWclRecent, rememberWcl, sites, wclId } from './wcl';

const code = 'AbCdEF1234567890';

it('extracts report identity and fight from official domains only', () => {
  expect(parseWclRef(`https://cn.warcraftlogs.com/reports/${code}#fight=12`))
    .toEqual({ site: 'global', code, fight: 12 });
  expect(parseWclRef(`classic.warcraftlogs.com/reports/${code}?fight=last`))
    .toEqual({ site: 'classic', code, fight: 'last' });
  expect(parseWclRef(code, 'forever')).toEqual({ site: 'forever', code });
  for (const input of [
    `https://cn.warcraftlogs.com.example.com/reports/${code}`,
    `https://evil.classic.warcraftlogs.com/reports/${code}`,
    `https://cn.classic.warcraftlogs.com:8443/reports/${code}`,
    `https://guest@cn.warcraftlogs.com/reports/${code}`,
    `http://cn.warcraftlogs.com/reports/${code}`,
    `https://cn.warcraftlogs.com/reports/${code}?fight=-1`,
  ]) {
    expect(() => parseWclRef(input)).toThrow();
  }
});

it.each(Object.entries(sites))('normalizes localized domains to %s', (site, host) => {
  const suffix = site === 'global' ? 'warcraftlogs.com' : host;
  const canonical = parseWclRef(`https://${host}/reports/${code}`);
  for (const locale of ['cn', 'tw', 'ko', 'de', 'es', 'fr', 'it', 'br', 'ru']) {
    const localized = parseWclRef(`https://${locale}.${suffix}/reports/${code}?fight=12`, 'global');
    expect(localized).toEqual({ site, code, fight: 12 });
    expect(wclId(localized)).toBe(wclId(canonical));
  }
});

it('remembers a fight without moving the existing report or merging two sites', () => {
  const report = { code, title: 'Raid', startTime: 12345, fights: [] };
  let entries = rememberWcl([], { site: 'classic', code }, report, 1);
  entries = rememberWcl(entries, { site: 'global', code }, report, 2);
  entries = rememberWcl(entries, parseWclRef(`cn.classic.warcraftlogs.com/reports/${code}#fight=42`), report, 3);
  expect(entries.map(({ ref, addedAt }) => [ref.site, ref.fight, addedAt]))
    .toEqual([['global', undefined, 2], ['classic', 42, 1]]);
});

it('restores legacy Chinese Retail recents and merges a duplicate at its original position', () => {
  const entry = { title: 'Raid', zone: null, fights: 2, startedAt: 12_345 };
  const key = 'openlogs.wclRecent.v1';
  localStorage.setItem(key, JSON.stringify([
    { ...entry, ref: { site: 'global', code }, addedAt: 20 },
    { ...entry, ref: { site: 'china', code, fight: 12 }, addedAt: 10 },
  ]));
  try {
    expect(readWclRecent()).toEqual([{ ...entry, ref: { site: 'global', code, fight: 12 }, addedAt: 10 }]);
  } finally {
    localStorage.removeItem(key);
  }
});

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FightRow, LogView } from '../api/types';
import { loadClassicRaidData } from '../classicRaidData';
import { locale, setLocale } from '../i18n/i18n';
import { compareLogFixture } from '../test/compareFixture';
import { encounterLabel, raidSections } from './raidSections';

const [wipe, aborted, kill] = compareLogFixture.fights;
const trash = { ...kill, index: 10, name: 'Guard', encounterId: 0, combat: { enemyCount: 1 } };

function log(game: LogView['dataGame'], fights: FightRow[]): LogView {
  return { ...compareLogFixture, game: { kind: game }, dataGame: game, fights };
}

describe('raid sections', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('/titan.json') && !url.endsWith('/pandaria.json')) return new Response(null, { status: 404 });
      const first = url.endsWith('/titan.json') ? 744 : 1132;
      return Response.json({
        build: 'test', spells: {},
        maps: { 603: { name: 'Ulduar', encounterIds: [first, 1136] } },
        encounters: { [first]: { mapId: 603, name: 'Leviathan' }, 1136: { mapId: 603, name: 'Ignis' } },
      });
    });
    try {
      await Promise.all([loadClassicRaidData('titan'), loadClassicRaidData('pandaria')]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([['titan', 744], ['pandaria', 1132]] as const)('uses the %s catalogue even when the encounter lacks a map', (game, encounterId) => {
    const boss = { ...kill, encounterId, name: 'Flame Leviathan', instanceId: 0, zone: null, groupSize: 25 };
    const { raids, otherCombat } = raidSections(log(game, [
      { ...trash, instanceId: 603, zone: 'Ulduar' }, boss,
      { ...boss, index: 4, difficulty: 4 }, { ...trash, index: 5, instanceId: 999 },
    ]), true);
    expect(raids).toHaveLength(1);
    expect(raids[0]).toMatchObject({ name: 'Ulduar', killed: 1, total: 2, groupSize: 25,
      roster: [{ id: encounterId, name: 'Flame Leviathan' }, { id: 1136, name: 'Ignis' }] });
    expect(raids[0].bosses).toHaveLength(2);
    expect(raids[0].combat.map(row => row.index)).toEqual([10]);
    expect(otherCombat.map(row => row.index)).toEqual([5]);
  });

  it('keeps identical boss IDs and zone labels in different instances separate, without borrowing a Classic roster', () => {
    const { raids, otherCombat } = raidSections(log('retail', [
      { ...wipe, instanceId: 998, encounterId: 744 },
      { ...kill, instanceId: 999, encounterId: 744 },
      { ...trash, instanceId: 999 }, { ...trash, index: 11, instanceId: 0 },
    ]), false);
    expect(raids.map(raid => [raid.killed, raid.total, raid.roster.length, raid.combat.length])).toEqual([[0, 1, 1, 0], [1, 1, 1, 1]]);
    expect(otherCombat.map(row => row.index)).toEqual([11]);
  });

  it('links a mapless pull by an unambiguous zone, excludes dungeons and skips hidden attempts', () => {
    const result = raidSections(log('retail', [
      { ...kill, instanceId: 123 }, trash, { ...wipe, runIndex: 7 }, { ...kill, index: 4, difficulty: 23 },
      { ...aborted, instanceId: 456, zone: 'Other raid' }, { ...trash, index: 9, runIndex: 7 },
    ]), true);
    expect(result.raids).toHaveLength(1);
    expect(result.raids[0].bosses[0].pulls.map(row => row.index)).toEqual([3]);
    expect(result.raids[0].combat.map(row => row.index)).toEqual([10]);
    expect(result.otherBosses.map(row => row.pulls[0].index)).toEqual([4]);
    expect(result.otherCombat).toEqual([]);
  });

  it('separates retail raids without map IDs using the journal and keeps unrecorded bosses in order', () => {
    const { raids } = raidSections(log('retail', [
      { ...kill, encounterId: 2902, name: 'Ulgrax', zone: null },
      { ...wipe, encounterId: 3009, name: 'Vexie', zone: null },
    ]), true);
    expect(raids.map(raid => [raid.name, raid.killed, raid.total, raid.recordedOnly])).toEqual([
      ['Nerub-ar Palace', 1, 8, false], ['Liberation of Undermine', 0, 8, false],
    ]);
    expect(raids[0].roster[0]).toEqual({ id: 2902, name: 'Ulgrax' });
    expect(raids[0].roster.at(-1)?.id).toBe(2922);
  });

  it('selects the Classic Era catalogue independently of the retail icon fallback', () => {
    const { raids } = raidSections({ ...compareLogFixture, game: { kind: 'classicEra' }, fights: [
      { ...kill, encounterId: 663, name: 'Lucifron', zone: null, difficulty: 9 },
    ] }, true);
    expect(raids[0]).toMatchObject({ name: 'Molten Core', total: 10, killed: 1, recordedOnly: false });
    expect(raids[0].roster.at(-1)).toMatchObject({ id: 3018, extra: true });
  });

  it('retains observed bosses outside a client roster and never selects missing or unrelated fights', () => {
    const { raids } = raidSections(log('titan', [
      { ...kill, instanceId: 603, encounterId: 744 },
      { ...wipe, instanceId: 603, encounterId: 9999 },
    ]), false);
    expect(raids[0].roster.map(row => row.id)).toEqual([744, 1136, 9999]);
    expect(raids[0].killed).toBe(1);
  });

  it('localizes known raid encounters while retaining their recorded text and IDs in the log', () => {
    const original = locale;
    const raid = { kind: 'hyjalSummit', groupSize: 20, encounterCount: 13 } as const;
    const row = { ...kill, encounterId: 3346, name: '鬼影缠身的卡斯里斯', raid };
    const unknown = { ...row, encounterId: 99001, name: '其他首领', index: 11 };
    const view = log('forever', [row, unknown]);
    try {
      setLocale('en-US');
      const [section] = raidSections(view, false).raids;
      expect(section.name).toBe('Hyjal Summit');
      expect(section.bosses.map(({ encounterId, name }) => [encounterId, name])).toEqual([
        [3346, 'Kathris the Haunted'], [99001, '其他首领'],
      ]);
      setLocale('zh-TW');
      expect(encounterLabel(view, row)).toBe('鬼影纏身的卡斯里斯');
      expect(encounterLabel(view, { ...row, name: 'Kathris the Haunted' })).toBe('鬼影纏身的卡斯里斯');
      setLocale('zh-CN');
      expect(encounterLabel(view, row)).toBe('鬼影缠身的卡斯里斯');
      expect(view.fights[0].name).toBe('鬼影缠身的卡斯里斯');
    } finally {
      setLocale(original);
    }
  });
});

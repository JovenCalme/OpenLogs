import { describe, expect, it } from 'vitest';
import type { DeathSignal } from '../../api/types';
import { damageEvidenceWindows, diagnoseWipe, summarizeWipes, type WipeInput } from './wipe';

function death(player: number, t: number, spellId: number | null, extra: Partial<DeathSignal> = {}): DeathSignal {
  return {
    player,
    t,
    resurrectedAt: null,
    killingBlow: spellId === null ? null : { spellId, environmental: false },
    damageLast5s: [],
    ...extra,
  };
}

function wipe(deaths?: readonly DeathSignal[], input: Partial<WipeInput> = {}): WipeInput {
  return { outcome: 'wipe', durationMs: 105_417, rosterSize: 30, deaths, ...input };
}

describe('wipe diagnosis', () => {
  it('keeps early damage, later collapse and a short pull with no confirmed death distinct', () => {
    const records = [death(1, 77_428, 1), death(2, 80_000, 2), death(3, 89_273, 3), death(4, 89_836, 3)];
    expect(damageEvidenceWindows(records, 105_443, { startMs: 89_273, endMs: 89_836, casualties: 2 })).toEqual([
      { kind: 'nearDeath', anchorMs: 80_000, startMs: 78_500, endMs: 81_501, deaths: 3 },
      { kind: 'wave', anchorMs: 89_273, startMs: 87_773, endMs: 89_837, deaths: 2 },
    ]);
    expect(damageEvidenceWindows([], 11_855, null)).toEqual([
      { kind: 'whole', anchorMs: 0, startMs: 0, endMs: 11_855, deaths: 0 },
    ]);
  });
  it('keeps the earlier loss distinct from a concentrated terminal wave and later stragglers', () => {
    // Timing and magnitude of the two waves follow the anonymized Heroic Sentinels log.
    const first = death(1, 77_428, 101, {
      damageLast5s: [{ spellId: 101, environmental: false }, { spellId: 102, environmental: false }],
    });
    const cluster = Array.from({ length: 18 }, (_, i) => death(i + 2, 89_273 + i * 33, 1284452));
    const end = death(20, 103_122, 103);
    const analysis = diagnoseWipe(wipe([end, ...cluster, first]));

    expect(analysis.firstDeath).toBe(first);
    expect(analysis.wave).toMatchObject({
      startMs: 89_273,
      endMs: 89_834,
      casualties: 18,
      killingBlows: [{ spellId: 1284452, env: false, count: 18 }],
    });
    expect(analysis.earlierDeaths).toEqual([first]);
    expect(analysis.earlierClues).toEqual([
      { spellId: 101, env: false, count: 1 },
      { spellId: 102, env: false, count: 1 },
    ]);
  });

  it('uses observed returns and the last life per player before measuring a wave', () => {
    const deaths = [
      death(1, 20_000, 9, { deadUntil: 20_500 }),
      death(2, 20_300, 9, { resurrectedAt: 21_000 }),
      death(1, 50_000, 1),
      death(1, 50_100, 1),
      death(3, 50_400, null),
    ];
    const result = diagnoseWipe(wipe(deaths, { rosterSize: 5 }));
    expect(result.wave).toMatchObject({
      startMs: 50_100,
      endMs: 50_400,
      casualties: 2,
      killingBlows: [{ spellId: 1, env: false, count: 1 }],
    });
    expect(diagnoseWipe(wipe(deaths.slice(0, 2), { rosterSize: 5 })).wave).toBeNull();
  });

  it('leaves a wave undetermined for scattered losses or insufficient evidence', () => {
    const scattered = [death(1, 35_000, 101), death(2, 45_000, 102), death(3, 55_000, 103)];
    expect(diagnoseWipe(wipe(scattered)).wave).toBeNull();
    expect(diagnoseWipe(wipe(scattered)).earlierClues).toEqual([]);
    expect(diagnoseWipe(wipe(undefined)).deathDataAvailable).toBe(false);
    expect(diagnoseWipe(wipe([])).deathDataAvailable).toBe(true);
    expect(diagnoseWipe(wipe([death(1, 105_418, 101)])).firstDeath).toBeNull();
  });

  it('retains the outgoing death details supplied by the caller and reports no wave on a kill', () => {
    const first = { ...death(1, 90_164, 1284452), playerName: 'Tank', context: [] };
    const second = { ...death(2, 90_979, 1284452), playerName: 'Healer', context: [] };
    const input = { ...wipe([], { rosterSize: 5, outcome: 'kill' }), deaths: [second, first] };
    const result = diagnoseWipe(input);
    expect(result.firstDeath?.playerName).toBe('Tank');
    expect(result.wave).toBeNull();
    expect(result.earlierDeaths).toEqual([]);
  });

  it('ranks recurrence by distinct wipes and separates early clues from terminal killing blows', () => {
    const earlier = (time: number) => death(1, time, 100, {
      damageLast5s: [{ spellId: 100, environmental: true }, { spellId: 100, environmental: true }],
    });
    const cluster = (count: number, time: number, spellId: number, offset = 2) => (
      Array.from({ length: count }, (_, i) => death(i + offset, time + i * 5, spellId))
    );
    const later = [earlier(77_071), ...cluster(6, 90_164, 1284452), ...cluster(13, 90_200, 200, 8)];
    const result = summarizeWipes([
      wipe([earlier(77_428), ...cluster(6, 89_273, 1284452)]),
      wipe(later, { durationMs: 94_348 }),
      wipe(later, { outcome: 'kill' }),
      wipe(later, { outcome: 'incomplete' }),
      wipe(),
      wipe([death(1, 101_000, 100)]),
    ]);
    expect(result).toEqual({
      wipeCount: 4,
      withDeathDataCount: 3,
      withWaveCount: 2,
      earlierClues: [
        { spellId: 100, env: false, pulls: 2, casualties: 2 },
        { spellId: 100, env: true, pulls: 2, casualties: 2 },
      ],
      waveBlows: [
        { spellId: 1284452, env: false, pulls: 2, casualties: 12 },
        { spellId: 200, env: false, pulls: 1, casualties: 13 },
      ],
    });
  });
});

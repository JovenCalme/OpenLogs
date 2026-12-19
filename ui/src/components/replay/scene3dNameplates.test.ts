import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayFixture } from '../../test/replayFixture';
import { indexHud } from './hudIndex';
import { type SceneCaption, drawCaptions, nameplateDetails } from './scene3dNameplates';

const [tank, healer, damage, pet, boss, add] = replayFixture.units;
const healerMana = { actor: healer.actor, powerType: 0, t: [1000, 2000], current: [750, 0], max: [1000, 1000] };
const hud = indexHud({ ...replayFixture, power: [
  healerMana,
  { ...healerMana, actor: tank.actor },
  { ...healerMana, actor: damage.actor },
] });

function recordCaption(bar: SceneCaption['bar']) {
  vi.stubGlobal('Path2D', class { constructor(readonly d: string) {} });
  const rects: { x: number; y: number; w: number; h: number; color: unknown }[] = [];
  const ctx = {
    fillStyle: '',
    measureText: () => ({ width: 48 }),
    fillRect(x: number, y: number, w: number, h: number) { rects.push({ x, y, w, h, color: this.fillStyle }); },
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn(),
  };
  const hits = drawCaptions(ctx as unknown as CanvasRenderingContext2D, [
    { actor: 1, text: 'Label', x: 100, y: 100, selected: false, dimmed: false, priority: 0, bar },
  ], new Map(), 200, 200);
  return { ctx, rects, hits };
}

afterEach(() => vi.unstubAllGlobals());

describe('3D nameplates', () => {
  it('identifies player roles and marks the boss independently of the adds', () => {
    expect([tank, healer, damage, pet, boss, add].map(unit => nameplateDetails(hud, unit, 1000, false).icon)).toEqual([
      'tank', 'healer', null, null, 'boss', null,
    ]);
  });

  it('takes mana from a living healer at the replay time and preserves zero', () => {
    expect(nameplateDetails(hud, healer, 999, false).manaPercent).toBeNull();
    expect(nameplateDetails(hud, healer, 1500, false).manaPercent).toBe(75);
    expect(nameplateDetails(hud, healer, 2000, false).manaPercent).toBe(0);
    expect(nameplateDetails(hud, healer, 1500, true).manaPercent).toBeNull();
    expect(nameplateDetails(hud, tank, 1500, false).manaPercent).toBeNull();
    expect(nameplateDetails(hud, damage, 1500, false).manaPercent).toBeNull();
    const hudWithoutMana = indexHud({ ...replayFixture, power: [{ ...healerMana, powerType: 1 }] });
    expect(nameplateDetails(hudWithoutMana, healer, 1500, false).manaPercent).toBeNull();
    const hudWithoutMax = indexHud({ ...replayFixture, power: [{ ...healerMana, max: [0, 0] }] });
    expect(nameplateDetails(hudWithoutMax, healer, 1500, false).manaPercent).toBeNull();
  });

  it('draws a separate thin mana bar below the healer health bar', () => {
    const bar = { percent: 90, value: null, enemy: false, ...nameplateDetails(hud, healer, 1500, false) };
    const { ctx, rects, hits } = recordCaption(bar);
    expect(ctx.fill).toHaveBeenCalledOnce();
    const [health, , , mana, , fill] = rects;
    expect(health.y + health.h).toBe(mana.y - 1);
    expect(health.w).toBe(mana.w);
    expect(mana.h).toBeLessThan(health.h);
    expect(fill.w).toBe((mana.w - 2) * 0.75);
    expect(hits[0].bottom).toBe(mana.y + mana.h);
    expect(recordCaption({ ...bar, manaPercent: null }).rects).toHaveLength(3);
  });

  it('draws the skull left of the boss health bar and omits it for adds', () => {
    const bar = { percent: 75, value: null, enemy: true };
    const { ctx, rects } = recordCaption({ ...bar, ...nameplateDetails(hud, boss, 0, false) });
    const [x, y] = ctx.translate.mock.calls[0];
    expect(x + 12).toBeLessThan(rects[0].x);
    expect(y).toBe(rects[0].y);
    const addCaption = recordCaption({ ...bar, ...nameplateDetails(hud, add, 0, false) });
    expect(addCaption.ctx.fill).not.toHaveBeenCalled();
  });
});

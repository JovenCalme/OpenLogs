import type { ReplayUnit } from '../../api/types';
import { formatPercent } from '../../i18n/format';
import type { HudIndex } from './hudIndex';
import { powerAt } from './playback';

type NameplateIcon = 'boss' | 'tank' | 'healer';
const ICON_GAP = 14;
const MANA_HEIGHT = 4;
const MANA_COLOR = '#4a7bea';
const icons = {
  boss: { path: 'M6 0.5C2.9 0.5 1 2.4 1 5c0 1.8.8 3 2.2 3.8V11h5.6V8.8C10.2 8 11 6.8 11 5 11 2.4 9.1.5 6 .5ZM2.8 4.2h2.3v2.2H2.8Zm4.1 0h2.3v2.2H6.9ZM5 7.6h2v1.3H5Z', color: '#f0f4fb' },
  tank: { path: 'M6 1 10 2.5v3c0 2.2-1.6 4.1-4 5.5C3.6 9.6 2 7.7 2 5.5v-3L6 1Z', color: '#8aceff' },
  healer: { path: 'M4.5 1.5h3v3h3v3h-3v3h-3v-3h-3v-3h3z', color: '#d7fba3' },
};
const paths = new Map<NameplateIcon, Path2D>();

export function nameplateDetails(hud: HudIndex, unit: ReplayUnit, time: number, dead: boolean) {
  const role = unit.kind === 'player' ? hud.roster.get(unit.actor)?.role : null;
  const icon: NameplateIcon | null = unit.kind === 'boss' ? 'boss' : role === 'tank' || role === 'healer' ? role : null;
  const sample = role === 'healer' && !dead ? powerAt(hud, unit.actor, time) : null;
  const manaPercent = sample?.powerType === 0 && Number.isFinite(sample.current) && Number.isFinite(sample.max)
    ? Math.min(100, Math.max(0, sample.current / sample.max * 100))
    : null;
  return { icon, manaPercent };
}

function drawIcon(ctx: CanvasRenderingContext2D, icon: NameplateIcon, x: number, y: number) {
  const { path, color } = icons[icon];
  let shape = paths.get(icon);
  if (!shape) {
    shape = new Path2D(path);
    paths.set(icon, shape);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 1;
  ctx.fillStyle = color;
  ctx.stroke(shape);
  ctx.fill(shape, 'evenodd');
  ctx.restore();
}

function drawBar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, percent: number | null, fill: string, selected = false) {
  ctx.fillStyle = selected ? '#ffcf73' : '#0e1218';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#242a33';
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  if (percent !== null && percent > 0) {
    ctx.fillStyle = fill;
    ctx.fillRect(x + 1, y + 1, (w - 2) * percent / 100, h - 2);
  }
}

export type SceneCaption = {
  text: string; x: number; y: number; selected: boolean; dimmed: boolean; priority: number; tint?: string; actor?: number;
  bar?: { percent: number | null; value: string | null; enemy: boolean; icon: NameplateIcon | null; manaPercent: number | null };
};
type CaptionBox = { left: number; right: number; top: number; bottom: number };
export type NameplateHit = CaptionBox & { actor: number };

export function drawCaptions(ctx: CanvasRenderingContext2D, captions: SceneCaption[], widths: Map<string, number>, width: number, height: number) {
  const occupied: CaptionBox[] = [];
  const nameplates: NameplateHit[] = [];
  ctx.textAlign = 'center';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#10141a';
  for (const { text, x, y, selected, dimmed, tint, bar, actor } of captions.sort((a, b) => b.priority - a.priority)) {
    ctx.font = `700 ${selected ? 13 : 11}px system-ui, sans-serif`;
    const key = `${Number(selected)}:${text}`;
    let halfWidth = widths.get(key);
    if (halfWidth === undefined) {
      halfWidth = Math.min(60, ctx.measureText(text).width / 2) + 5;
      widths.set(key, halfWidth);
    }
    const iconWidth = bar?.icon ? ICON_GAP : 0;
    const manaSpace = bar && bar.manaPercent !== null ? MANA_HEIGHT + 1 : 0;
    const plateWidth = bar ? Math.max(bar.enemy ? 104 : 72, halfWidth * 2 + (bar.enemy ? 32 : 0)) + iconWidth : halfWidth * 2;
    const plateHeight = bar ? (bar.enemy ? 30 : 23) + manaSpace : 19;
    const plateX = Math.min(width - plateWidth / 2 - 2, Math.max(plateWidth / 2 + 2, x));
    const box = { left: plateX - plateWidth / 2, right: plateX + plateWidth / 2, top: y - plateHeight, bottom: y };
    if (box.left < 2 || box.right > width - 2 || box.top < 0 || box.bottom > height) continue;
    if (occupied.some((other) => box.left < other.right + 2 && box.right > other.left - 2 && box.top < other.bottom + 2 && box.bottom > other.top - 2)) continue;
    occupied.push(box);
    if (actor !== undefined) nameplates.push({ ...box, actor });
    ctx.globalAlpha = dimmed ? 0.4 : 1;
    if (bar) {
      const skull = bar.icon === 'boss';
      const role = bar.icon === 'tank' || bar.icon === 'healer' ? bar.icon : null;
      const stripX = box.left + (skull ? iconWidth : 0);
      const stripWidth = box.right - stripX;
      const stripHeight = bar.enemy ? 12 : 7;
      const stripY = y - stripHeight - manaSpace;
      drawBar(ctx, stripX, stripY, stripWidth, stripHeight, bar.percent, bar.enemy ? '#cb3b39' : tint || '#8ea4bb', selected);
      if (skull) drawIcon(ctx, 'boss', box.left, stripY);
      if (bar.manaPercent !== null) drawBar(ctx, stripX, y - MANA_HEIGHT, stripWidth, MANA_HEIGHT, bar.manaPercent, MANA_COLOR);
      if (bar.enemy || bar.percent === null) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#f8f9fc';
        const percent = bar.percent === null ? '—' : formatPercent(Math.round(bar.percent * 10) / 10);
        ctx.strokeText(percent, box.right - 2, stripY - 3);
        ctx.fillText(percent, box.right - 2, stripY - 3);
        if (bar.value) {
          ctx.strokeText(bar.value, box.right - 3, y - 2, stripWidth - 6);
          ctx.fillText(bar.value, box.right - 3, y - 2, stripWidth - 6);
        }
      }
      const alignLeft = bar.enemy || bar.percent === null;
      ctx.textAlign = alignLeft ? 'left' : 'center';
      const roleWidth = role ? iconWidth : 0;
      const textX = alignLeft ? stripX + 2 + roleWidth : plateX + roleWidth / 2;
      const maxText = stripWidth - roleWidth - (alignLeft ? 45 : 5);
      if (role) {
        const renderedWidth = Math.min(halfWidth * 2 - 10, maxText);
        drawIcon(ctx, role, textX - roleWidth - (alignLeft ? 0 : renderedWidth / 2), stripY - 14);
      }
      ctx.fillStyle = selected ? '#ffe09b' : '#f8f9fc';
      ctx.strokeText(text, textX, stripY - 3, maxText);
      ctx.fillText(text, textX, stripY - 3, maxText);
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = selected ? '#ffe09b' : '#f0f4fb';
      ctx.strokeText(text, plateX, y - 4, 120);
      ctx.fillText(text, plateX, y - 4, 120);
    }
  }
  ctx.globalAlpha = 1;
  return nameplates;
}

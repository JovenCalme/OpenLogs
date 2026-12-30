import { heartPath, rolePaths } from '../reports/rolePaths';
import type { MemberReview } from './memberReviews';

export type ReportTone = 'damage' | 'healing' | 'danger' | 'tank' | 'progress' | 'neutral';

export interface RaidSummaryPngRow {
  title: string;
  members?: readonly MemberReview[];
  lines?: readonly string[];
  highlight?: string;
  timeline?: { durationMs: number; firstDeathMs?: number; wave?: readonly [number, number]; label: string };
  evidence?: readonly ReportEvidence[];
}

interface ReportEvidence {
  title: string;
  summary: string;
  tone: ReportTone;
  lines?: readonly string[];
  events?: readonly { label: string; value: string; tone: ReportTone }[];
}

interface ReportRanking {
  title: string;
  tone: 'damage' | 'healing';
  rows: { name: string; value: string; detail: string; fraction: number }[];
}

interface Leaderboard {
  player: string;
  metric: string;
  unit?: string;
  share?: string;
  rows: {
    rank: number;
    name: string;
    role?: keyof typeof rolePaths | null;
    spec?: string | null;
    iconUrls?: string[];
    nameColor?: string;
    color?: string;
    fraction: number;
    value: string;
    rate?: string;
    share?: string;
    detail?: string;
    review?: boolean;
  }[];
}

export interface RaidSummaryPng {
  title: string;
  subtitle?: string;
  fileName?: string;
  edition?: string;
  conclusionTitle?: string;
  conclusion: readonly string[];
  conclusionTone?: ReportTone;
  kpis: readonly { label: string; value: string; detail?: string; tone?: ReportTone }[];
  rankings?: readonly ReportRanking[];
  leaderboard?: Leaderboard;
  rankingNote?: string;
  sections: readonly { title: string; rows: readonly RaidSummaryPngRow[]; columns?: 1 | 2; tone?: ReportTone }[];
  footer?: string;
}

const WIDTH = 1200;
const MARGIN = 56;
const CONTENT = WIDTH - MARGIN * 2;
const GAP = 12;
const MAX_SIDE = 8192;
const MIN_SCALE = 0.6;
const FONT = '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
const PALETTE = {
  backdrop: '#0c1220',
  paper: '#141e2e',
  frame: '#334157',
  primary: '#f1f6ff',
  secondary: '#c0ccdd',
  accent: '#6be1c4',
};
const TONES: Record<ReportTone, { ink: string; surface: string; border: string }> = {
  damage: { ink: '#ffd18c', surface: '#2c231b', border: '#7d522a' },
  healing: { ink: '#8df0b3', surface: '#142b25', border: '#376649' },
  danger: { ink: '#ff9c9c', surface: '#2d1e2b', border: '#774450' },
  tank: { ink: '#9ad4ff', surface: '#192a3d', border: '#375b7e' },
  progress: { ink: '#7ee8d4', surface: '#152d30', border: '#3b6967' },
  neutral: { ink: PALETTE.secondary, surface: PALETTE.paper, border: PALETTE.frame },
};

/** Wrap on word boundaries where possible and by code point when a name is wider than its column. */
function textLines(ctx: CanvasRenderingContext2D, value: string, width: number): string[] {
  return value.split(/\r?\n/u).flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.trim().split(/\s+/u)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      if (ctx.measureText(word).width <= width) {
        line = word;
        continue;
      }
      for (const character of word) {
        if (line && ctx.measureText(line + character).width > width) {
          lines.push(line);
          line = character;
        } else {
          line += character;
        }
      }
    }
    lines.push(line);
    return lines;
  });
}

async function leaderboardIcons(rows: Leaderboard['rows']) {
  const cache = new Map<string, Promise<HTMLImageElement | undefined>>();
  return Promise.all(rows.map(async row => {
    for (const src of row.iconUrls ?? []) {
      let loading = cache.get(src);
      if (!loading) {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.src = src;
        loading = image.decode().then(() => image, () => undefined);
        cache.set(src, loading);
      }
      const image = await loading;
      if (image) return image;
    }
  }));
}

function reportLayout(ctx: CanvasRenderingContext2D, report: RaidSummaryPng, draw: boolean, icons: (HTMLImageElement | undefined)[] = []) {
  ctx.textBaseline = 'top';
  let painting = draw;
  function write(text: string, x: number, y: number, width: number, size: number, color: string, heavy = false, right = false) {
    ctx.font = `${heavy ? 700 : 400} ${size}px ${FONT}`;
    const lineHeight = Math.ceil(size * 1.45);
    const lines = textLines(ctx, text, width);
    if (painting) {
      ctx.fillStyle = color;
      ctx.textAlign = right ? 'right' : 'left';
      lines.forEach((line, index) => ctx.fillText(line, right ? x + width : x, y + lineHeight * index));
    }
    return y + lines.length * lineHeight;
  }

  function box(x: number, y: number, width: number, height: number, tone: ReportTone) {
    const color = TONES[tone];
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 12);
    ctx.fillStyle = color.surface;
    ctx.fill();
    ctx.strokeStyle = color.border;
    ctx.stroke();
  }

  function bar(x: number, y: number, width: number, height: number, color: string) {
    if (!painting || width <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  }

  function grid<T>(entries: readonly T[], columns: number, start: number, render: (entry: T, x: number, y: number, width: number) => number, tone: (entry: T) => ReportTone, padding = 18) {
    const width = (CONTENT - GAP * (columns - 1)) / columns;
    let y = start;
    for (let offset = 0; offset < entries.length; offset += columns) {
      const row = entries.slice(offset, offset + columns);
      painting = false;
      const height = Math.max(...row.map((entry) => render(entry, 0, padding, width) + padding));
      painting = draw;
      if (draw) {
        row.forEach((entry, index) => {
          const x = MARGIN + index * (width + GAP);
          box(x, y, width, height, tone(entry));
          render(entry, x, y + padding, width);
        });
      }
      y += height + GAP;
    }
    return y;
  }

  let y = write(report.edition ? `OpenLogs  ·  ${report.edition}` : 'OpenLogs', MARGIN, MARGIN, CONTENT, 21, PALETTE.accent, true) + 7;
  y = write(report.title, MARGIN, y, CONTENT, 43, PALETTE.primary, true) + 6;
  if (report.subtitle) y = write(report.subtitle, MARGIN, y, CONTENT, 20, PALETTE.secondary);
  y += 24;

  function glyph(path: string, x: number, y: number, color: string) {
    if (!painting) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1.35, 1.35);
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
    ctx.restore();
  }

  function writeRow(row: RaidSummaryPngRow, x: number, top: number, width: number, tone: ReportTone) {
    const color = TONES[tone];
    let end = row.title ? write(row.title, x + 18, top, width - 36, 24, PALETTE.primary, true) + 4 : top;
    if (row.highlight) end = write(row.highlight, x + 18, end, width - 36, 25, color.ink, true) + 5;
    for (const line of row.lines ?? []) end = write(line, x + 18, end, width - 36, 19, PALETTE.secondary) + 3;
    for (const member of row.members ?? []) {
      const ink = TONES[member.role === 'healer' ? 'healing' : 'tank'].ink;
      const right = x + width - 18;
      const track = width - 840;
      glyph(rolePaths[member.role], x + 18, end, ink);
      bar(x + 452, end + 7, track, 9, PALETTE.frame);
      bar(x + 452, end + 7, track * member.fraction, 9, ink);
      bar(x + 452 + track, end + 4, 2, 15, PALETTE.secondary);
      glyph(heartPath, right - 95, end, TONES.danger.ink);
      end = Math.max(
        write(member.player.name, x + 50, end, 240, 18, PALETTE.primary, true),
        write(member.rate, x + 302, end, 145, 18, ink),
        write(member.gap, right - 352, end, 98, 18, TONES.danger.ink, true),
        write(member.median, right - 246, end, 145, 18, PALETTE.secondary),
        write(member.alive, right - 66, end, 66, 18, PALETTE.primary),
      ) + 9;
    }
    if (row.timeline && row.timeline.durationMs > 0) {
      const { firstDeathMs, wave, durationMs, label } = row.timeline;
      const length = width - 36;
      const position = (ms: number) => Math.max(0, Math.min(length, ms / durationMs * length));
      const left = x + 18;
      const trackY = end + 6;
      bar(left, trackY, length, 6, color.border);
      if (wave) {
        const start = Math.min(position(wave[0]), length - 5);
        bar(left + start, trackY, Math.max(5, position(wave[1]) - start), 6, color.ink);
      }
      if (firstDeathMs !== undefined) bar(left + Math.min(position(firstDeathMs), length - 3), trackY - 3, 3, 12, PALETTE.primary);
      end = write(label, left, trackY + 14, length, 16, PALETTE.secondary);
    }
    for (const evidence of row.evidence ?? []) {
      const left = x + 18;
      const blockWidth = width - 36;
      const blockTop = end + 12;
      const show = painting;
      const render = () => {
        const ink = TONES[evidence.tone].ink;
        let next = write(evidence.title, left + 15, blockTop + 13, blockWidth - 30, 17, ink, true);
        next = write(evidence.summary, left + 15, next + 2, blockWidth - 30, 20, PALETTE.primary, true);
        for (const line of evidence.lines ?? []) next = write(line, left + 15, next + 4, blockWidth - 30, 17, PALETTE.secondary);
        for (const event of evidence.events ?? []) {
          const start = next + 4;
          next = Math.max(
            write(event.label, left + 15, start, blockWidth * 0.64 - 15, 16, PALETTE.secondary),
            write(event.value, left + blockWidth * 0.64, start, blockWidth * 0.36 - 15, 16, TONES[event.tone].ink, true),
          );
        }
        return next + 13;
      };
      painting = false;
      end = render();
      painting = show;
      if (show) {
        box(left, blockTop, blockWidth, end - blockTop, evidence.tone);
        render();
      }
    }
    return end;
  }

  if (report.conclusion.length) {
    const tone = report.conclusionTone ?? 'progress';
    const [highlight, ...lines] = report.conclusion;
    y = grid([{ title: report.conclusionTitle ?? '', highlight, lines }], 1, y, (row, x, top, width) => writeRow(row, x, top, width, tone), () => tone);
  }
  y = grid(report.kpis, Math.min(4, report.kpis.length) || 1, y, (entry, x, top, width) => {
    const ink = TONES[entry.tone ?? 'neutral'].ink;
    let next = write(entry.label, x + 18, top, width - 36, 18, ink, true);
    next = write(entry.value, x + 18, next + 4, width - 36, 36, PALETTE.primary, true);
    return entry.detail ? write(entry.detail, x + 18, next, width - 36, 15, PALETTE.secondary) : next;
  }, (entry) => entry.tone ?? 'neutral');

  function rankings(start: number) {
    if (!report.rankings?.length) return start;
    const end = grid(report.rankings, Math.min(2, report.rankings.length), start + 16, (entry, x, top, width) => {
      const ink = TONES[entry.tone].ink;
      let next = write(entry.title, x + 18, top, width - 36, 26, ink, true) + 9;
      for (const row of entry.rows) {
        next = write(`${row.name}  ·  ${row.value}`, x + 18, next, width - 36, 20, PALETTE.primary, true);
        next = write(row.detail, x + 18, next, width - 36, 16, PALETTE.secondary);
        bar(x + 18, next + 1, width - 36, 5, TONES[entry.tone].border);
        bar(x + 18, next + 1, (width - 36) * row.fraction, 5, ink);
        next += 15;
      }
      return next;
    }, (entry) => entry.tone);
    return report.rankingNote ? write(report.rankingNote, MARGIN, end + 1, CONTENT, 16, PALETTE.secondary) : end;
  }

  function leaderboard(table: Leaderboard, top: number) {
    const left = MARGIN + 14;
    const right = WIDTH - MARGIN - 14;
    const iconX = left + 75;
    const iconSize = 38;
    const nameX = iconX + iconSize + 12;
    const trackX = nameX + 242;
    const shareX = right - 94;
    const rateX = shareX - 124;
    const valueX = (table.unit ? rateX : right) - 130;
    function number(text: string, x: number, width: number, y: number, heading = false) {
      return write(text, x, y, width, heading ? 16 : 19, heading ? PALETTE.secondary : PALETTE.primary, !heading, true);
    }
    const head = top + 10;
    let next = Math.max(
      write('#', left, head, 40, 16, PALETTE.secondary),
      write(table.player, nameX, head, 230, 16, PALETTE.secondary),
      write(table.metric, trackX, head, valueX - trackX + 120, 16, PALETTE.secondary),
      table.unit ? number(table.unit, rateX, 110, head, true) : head,
      table.share ? number(table.share, shareX, 94, head, true) : head,
    ) + 9;
    for (const [index, row] of table.rows.entries()) {
      bar(MARGIN, next, CONTENT, 1, PALETTE.frame);
      const y = next + 13;
      const color = row.color || PALETTE.accent;
      const center = y + (row.spec ? 23 : 17);
      write(String(row.rank), left, center - 11, 42, 18, PALETTE.secondary, true);
      if (row.role) glyph(rolePaths[row.role], left + 44, center - 11, row.role === 'healer' ? TONES.healing.ink : TONES.tank.ink);
      const icon = icons[index];
      if (icon) {
        const iconY = center - iconSize / 2;
        bar(iconX - 1, iconY - 1, iconSize + 2, iconSize + 2, color);
        ctx.drawImage(icon, iconX, iconY, iconSize, iconSize);
      }
      let nameEnd = write(row.name, nameX, row.spec ? y : center - 11, 228, 19, row.nameColor || row.color || PALETTE.primary, true);
      if (row.spec) nameEnd = write(row.spec, nameX, nameEnd, 228, 15, PALETTE.secondary);
      const track = valueX - trackX - 10;
      bar(trackX, y + 5, track, 13, PALETTE.frame);
      bar(trackX, y + 5, track * row.fraction, 13, color);
      let end = Math.max(
        number(row.value, valueX, 116, y),
        row.rate ? number(row.rate, rateX, 110, y) : y,
        row.share ? number(row.share, shareX, 94, y) : y,
      );
      if (row.detail) end = write(row.detail, trackX, end, right - trackX, 15, row.review ? TONES.danger.ink : PALETTE.secondary);
      next = Math.max(nameEnd, end, center + iconSize / 2) + 9;
    }
    bar(MARGIN, next, CONTENT, 1, PALETTE.frame);
    return next;
  }

  if (report.leaderboard) y = leaderboard(report.leaderboard, y);
  for (const section of report.sections) {
    if (!section.rows.length) continue;
    const tone = section.tone ?? 'neutral';
    y = write(section.title, MARGIN, y + 18, CONTENT, 28, TONES[tone].ink, true) + GAP;
    y = grid(section.rows, section.columns ?? 1, y, (row, x, top, width) => writeRow(row, x, top, width, tone), () => tone);
  }
  y = rankings(y);
  if (report.footer) y = write(report.footer, MARGIN, y + 22, CONTENT, 16, PALETTE.secondary);
  return y + MARGIN;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error('PNG encoding failed'));
  }, 'image/png'));
}

export class RaidSummaryPngSizeError extends Error {
  constructor() { super('Raid summary is too tall to export as one PNG'); }
}

/** Render from the same data as the page. Remote images, DOM screenshot APIs and screen size play no part. */
export async function renderRaidSummaryPng(report: RaidSummaryPng): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas is unavailable');
  const height = Math.ceil(reportLayout(ctx, report, false));
  const scale = Math.min(1, MAX_SIDE / height);
  if (scale < MIN_SCALE) throw new RaidSummaryPngSizeError();
  canvas.width = Math.ceil(WIDTH * scale);
  canvas.height = Math.ceil(height * scale);

  ctx.fillStyle = PALETTE.backdrop;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  const icons = report.leaderboard ? await leaderboardIcons(report.leaderboard.rows) : [];
  reportLayout(ctx, report, true, icons);
  return canvasToPng(canvas);
}

type SavePicker = (options: {
  suggestedName: string;
  types: { accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

function suggestedName(report: Pick<RaidSummaryPng, 'title' | 'fileName'>): string {
  const stem = (report.fileName ?? report.title).replace(/\.png$/iu, '')
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').trim().replace(/\.+$/u, '');
  return `${Array.from(stem).slice(0, 100).join('') || 'OpenLogs'}.png`;
}

/** Call directly from the export button so the file picker retains user activation. */
export async function exportRaidSummaryPng(
  source: RaidSummaryPng | (Pick<RaidSummaryPng, 'title' | 'fileName'> & { prepare: () => Promise<RaidSummaryPng> }),
): Promise<boolean> {
  const name = suggestedName(source);
  const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
  let file: FileSystemFileHandle | undefined;
  if (picker) {
    try {
      file = await picker.call(window, { suggestedName: name, types: [{ accept: { 'image/png': ['.png'] } }] });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      // Some WebViews expose the picker but decline it for their app origin.
      if (!(error instanceof DOMException) || !['SecurityError', 'NotSupportedError'].includes(error.name)) throw error;
    }
  }
  const report = 'prepare' in source ? await source.prepare() : source;
  const blob = await renderRaidSummaryPng(report);
  if (file) {
    const writer = await file.createWritable();
    await blob.stream().pipeTo(writer);
  } else {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    try {
      link.click();
    } finally {
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }
  }
  return true;
}

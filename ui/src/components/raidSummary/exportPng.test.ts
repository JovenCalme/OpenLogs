import { afterEach, expect, it, vi } from 'vitest';
import { renderRaidSummaryPng, type RaidSummaryPng } from './exportPng';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('draws local spec or class icons and retains every player if icons fail', async () => {
  const specIcon = '/images/icons/spec.webp';
  const classIcon = '/images/icons/class.webp';
  const missingSpec = '/images/icons/missing-spec.webp';
  const missingClass = '/images/icons/missing-class.webp';
  const unusedClass = '/images/icons/unused.webp';
  const pathOf = (src: string) => new URL(src, window.location.href).pathname;
  const requested = vi.fn();
  class TestImage {
    src = '';
    width = 32;
    height = 32;
    naturalWidth = 32;
    naturalHeight = 32;

    async decode() {
      const path = pathOf(this.src);
      requested(path);
      if (path === missingSpec || path === missingClass) throw new Error('Image could not be decoded');
    }
  }
  vi.stubGlobal('Image', TestImage);

  const drawImage = vi.fn();
  const drawnText = vi.fn();
  const context = {
    fillStyle: '',
    fillText(text: string) { drawnText(text, this.fillStyle); },
    drawImage,
    fillRect: vi.fn(),
    scale: vi.fn(),
    measureText: () => ({ width: 0 }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const png = new Blob(['png'], { type: 'image/png' });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(png));

  const rows = [
    { rank: 1, name: 'Spec Player', value: '300', fraction: 1, iconUrls: [specIcon, unusedClass], nameColor: '#3fc7eb', color: '#91adb5' },
    { rank: 2, name: 'Class Player', value: '200', fraction: 2 / 3, iconUrls: [missingSpec, classIcon], nameColor: '#c69b6d' },
    { rank: 3, name: 'Missing Icons', value: '100', fraction: 1 / 3, iconUrls: [missingSpec, missingClass], nameColor: '#fff468' },
  ];
  const report: RaidSummaryPng = {
    title: 'Boss rankings',
    conclusion: [],
    kpis: [],
    sections: [],
    leaderboard: { player: 'Player', metric: 'Damage', rows },
  };

  expect(await renderRaidSummaryPng(report)).toBe(png);
  for (const { name, nameColor } of rows) expect(drawnText).toHaveBeenCalledWith(name, nameColor);
  expect(drawImage.mock.calls.map(([image]) => pathOf(image.src))).toEqual([specIcon, classIcon]);
  expect(requested).toHaveBeenCalledWith(missingClass);
  expect(requested).not.toHaveBeenCalledWith(unusedClass);
});

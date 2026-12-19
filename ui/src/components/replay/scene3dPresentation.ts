export type SceneQuality = 'auto' | 'smooth';
type Detail = 'live' | 'still' | 'camera' | 'label' | 'liveLabel';
type Tier = 0 | 1 | 2;

// The overlay is separate so scaling the scene never changes CSS hit testing.
const budgets = [
  { live: 2_200_000, camera: 1_500_000, liveLabel: 3_000_000, still: 5_600_000, label: 7_500_000 },
  { live: 1_300_000, camera: 960_000, liveLabel: 2_100_000, still: 4_000_000, label: 5_000_000 },
  { live: 780_000, camera: 540_000, liveLabel: 1_400_000, still: 2_200_000, label: 3_000_000 },
];

export function scenePixelRatio(width: number, height: number, dpr: number, detail: Detail, tier: Tier = 0): number {
  const pixels = budgets[tier][detail];
  const maxDpr = detail === 'live' || detail === 'camera' ? 1.35 : 2;
  return Math.min(dpr, maxDpr, Math.sqrt(pixels / Math.max(1, width * height)));
}

export function softwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|\bwarp\b/i.test(name);
}

export function rendererLabel(name: string) {
  if (softwareRenderer(name)) return 'replay.sceneSoftware' as const;
  if (/nvidia|radeon|amd |intel|apple (?:m[0-9]|gpu)|adreno|mali|geforce/i.test(name)) return 'replay.sceneHardware' as const;
  return 'replay.sceneRenderer' as const;
}

/** Keep the deadline across display ticks (including 120/144 Hz panels).
 * Sample sustained load, not one long asset upload or a pause between inputs. */
export function scenePacing(software: boolean) {
  let auto: Tier = software ? 2 : 0;
  let next = 0;
  let last = -Infinity;
  let pressure = 0;
  let stable = 0;
  function underLoad() {
    stable = 0;
    if (auto < 2 && ++pressure >= 8) {
      auto = auto === 0 ? 1 : 2;
      pressure = 0;
    }
  }
  const tier = (quality: SceneQuality) => quality === 'smooth' ? 2 : auto;
  return {
    tier,
    ready(at: number, quality: SceneQuality, gpuBusy: () => boolean) {
      if (at < next - 1) return false;
      if (gpuBusy()) {
        if (quality === 'auto') underLoad();
        return false;
      }
      const interval = 1000 / (tier(quality) === 2 ? 30 : 60);
      next = (at - next >= interval ? at : next) + interval;
      return true;
    },
    sample(at: number, elapsed: number, playing: boolean, quality: SceneQuality) {
      const delta = at - last;
      last = at;
      if (software || quality !== 'auto' || delta > 250) {
        pressure = stable = 0;
        return;
      }
      const slow = elapsed > 13 || (playing && delta > 25);
      if (auto < 2 && slow) {
        underLoad();
      } else {
        pressure = Math.max(0, pressure - 1);
        // Require a long steady run before spending more pixels again.
        stable = playing && elapsed < 8 && delta < (auto === 2 ? 39 : 23) ? stable + delta : 0;
        if (auto > 0 && stable >= 5000) {
          auto = auto === 2 ? 1 : 0;
          stable = pressure = 0;
        }
      }
    },
  };
}

/** Count intervals between submitted frames, never animation callbacks skipped by pacing. */
export function sceneFrameRate(display: (text: string) => void) {
  let start: number | undefined;
  let frames = 0;
  let last = '';
  function show(text: string) {
    if (text === last) return;
    last = text;
    display(text);
  }
  function reset() {
    start = undefined;
    frames = 0;
    show('— FPS');
  }
  return {
    reset,
    drawn(at: number) {
      if (start === undefined) {
        start = at;
        return;
      }
      frames++;
      const elapsed = at - start;
      if (elapsed < 500) return;
      show(Math.round(frames * 1000 / elapsed) + ' FPS');
      frames = 0;
      start = at;
    },
  };
}

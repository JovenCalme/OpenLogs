import { describe, expect, it, vi } from 'vitest';
import { gpuFrameQueue, rendererName, sceneContext } from './scene3dContext';
import { sceneFrameRate, scenePacing, scenePixelRatio, softwareRenderer } from './scene3dPresentation';

describe('replay rendering policy', () => {
  it('prefers a fast WebGL adapter and retries without MSAA before falling back to 2D', () => {
    const getContext = vi.fn().mockReturnValueOnce(null).mockReturnValueOnce('fallback').mockReturnValue(null);
    const canvas = { getContext } as unknown as HTMLCanvasElement;
    expect(sceneContext(canvas)).toBe('fallback');
    expect(getContext).toHaveBeenNthCalledWith(1, 'webgl2', expect.objectContaining({
      powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true,
    }));
    expect(getContext).toHaveBeenNthCalledWith(2, 'webgl2', { alpha: false, antialias: false });
    expect(sceneContext(canvas)).toBeNull();
  });

  it('does not require driver details to render and limits known software devices', () => {
    const gl = { RENDERER: 1, getExtension: () => null, getParameter: (key: number) => key === 1 && 'WebKit WebGL' };
    expect(rendererName(gl as unknown as WebGL2RenderingContext)).toBe('WebKit WebGL');
    expect(softwareRenderer('ANGLE (NVIDIA GeForce RTX 4090)')).toBe(false);
    for (const name of ['SwiftShader Device', 'Microsoft Basic Render Driver', 'llvmpipe']) {
      expect(scenePacing(softwareRenderer(name)).tier('auto')).toBe(2);
    }
  });

  it('uses nonblocking GPU polling and releases outstanding fences on failure or disposal', () => {
    const gl = {
      TIMEOUT_EXPIRED: 1, WAIT_FAILED: 2, SYNC_GPU_COMMANDS_COMPLETE: 3,
      fenceSync: vi.fn(() => ({})), deleteSync: vi.fn(),
      clientWaitSync: vi.fn().mockReturnValueOnce(1).mockReturnValueOnce(4).mockReturnValueOnce(2),
    };
    const q = gpuFrameQueue(gl as unknown as WebGL2RenderingContext);
    q.submitted();
    expect(q.busy()).toBe(false);
    q.submitted();
    expect(q.busy()).toBe(true);
    expect(gl.clientWaitSync).toHaveBeenCalledWith(gl.fenceSync.mock.results[0].value, 0, 0);
    expect(q.busy()).toBe(false);
    q.submitted();
    expect(q.busy()).toBe(false);
    q.submitted();
    q.dispose();
    expect(gl.deleteSync).toHaveBeenCalledTimes(3);
    expect(gl.fenceSync).toHaveBeenCalledTimes(3);
  });

  it.each([60, 120, 144])('paces both modes on a %i Hz display', hz => {
    for (const quality of ['smooth', 'auto'] as const) {
      const clock = scenePacing(false);
      let count = 0;
      for (let i = 0; i < hz * 3; i++) if (clock.ready(i * 1000 / hz, quality, () => false)) count++;
      expect(count).toBe(quality === 'smooth' ? 90 : 180);
    }
  });

  it('reacts to sustained CPU or GPU pressure, not sporadic input, and recovers gradually', () => {
    const clock = scenePacing(false);
    for (let i = 0; i < 10; i++) clock.sample(i * 150, 2, false, 'auto');
    expect(clock.tier('auto')).toBe(0);
    for (let i = 0; i < 8; i++) clock.sample(1380 + i * 30, 17, true, 'auto');
    expect(clock.tier('auto')).toBe(1);
    for (let i = 0; i < 8; i++) expect(clock.ready(1600 + i * 10, 'auto', () => true)).toBe(false);
    expect(clock.tier('auto')).toBe(2);
    for (let i = 0; i < 160; i++) clock.sample(1700 + i * 33, 3, true, 'auto');
    expect(clock.tier('auto')).toBe(1);
    expect(clock.tier('smooth')).toBe(2);
  });

  it('bounds both high-DPI surfaces while moving and restores detail on pause', () => {
    for (const tier of [0, 1, 2] as const) {
      const ratio = (detail: Parameters<typeof scenePixelRatio>[3]) => scenePixelRatio(2560, 1440, 2, detail, tier);
      expect(ratio('camera')).toBeLessThan(ratio('live'));
      expect(ratio('live')).toBeLessThan(ratio('still'));
      expect(ratio('liveLabel')).toBeLessThan(ratio('label'));
    }
  });
});

describe('3D replay frame counter', () => {
  it('reports rendered intervals per second without rewriting unchanged values', () => {
    const display = vi.fn();
    const meter = sceneFrameRate(display);
    meter.reset();
    for (let i = 0; i <= 60; i++) meter.drawn(i * 1000 / 60);
    expect(display.mock.calls).toEqual([['— FPS'], ['60 FPS']]);
    for (let i = 1; i <= 15; i++) meter.drawn(1000 + i * 1000 / 30);
    expect(display).toHaveBeenLastCalledWith('30 FPS');
  });

  it('excludes idle time on pause, tab switches and resume', () => {
    const display = vi.fn();
    const meter = sceneFrameRate(display);
    meter.drawn(0);
    meter.drawn(250);
    meter.reset();
    meter.drawn(60000);
    expect(display.mock.calls).toEqual([['— FPS']]);
    meter.drawn(60500);
    expect(display).toHaveBeenLastCalledWith('2 FPS');
  });
});

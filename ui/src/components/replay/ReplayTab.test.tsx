import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/i18n';
import { initialState, useApp } from '../../store';
import { overviewFixture } from '../../test/overviewFixture';
import { replayFixture } from '../../test/replayFixture';
import { ReplayControls } from './ReplayControls';
import { ReplayTab } from './ReplayTab';

vi.mock('../../api/client', () => ({ api: {} }));
vi.mock('./ReplayScene3D', () => ({
  default: ({ quality, onRenderer }: { quality: string; onRenderer(name: string): void }) => {
    useEffect(() => { onRenderer('Example WebGL renderer'); }, [onRenderer]);
    return <div aria-label="3D scene test">{quality}</div>;
  },
}));

const replay = () => useApp.getState().replay;
const { setReplayTime, setTab, loadReplay } = useApp.getState();

beforeEach(() => {
  useApp.setState({ ...initialState(), tab: 'replay', replayData: replayFixture, setReplayTime, setTab, loadReplay });
});

afterEach(() => vi.restoreAllMocks());

describe('ReplayTab', () => {
  it('exposes independent spell switches in 3D and keeps the effect control in 2D', async () => {
    const controls = { data: replayFixture, bounds: { startMs: 0, endMs: 300_000 }, limitMs: 300_000,
      cameraControls: { current: null }, orbitControls: { current: null }, onViewMode: vi.fn(),
      sceneUnavailable: false, sceneInUse: true };
    const view = render(<ReplayControls {...controls} viewMode="3d" />);
    const boss = screen.getByRole('button', { name: t('replay.bossEffects') });
    const player = screen.getByRole('button', { name: t('replay.playerEffects') });
    expect(boss).toHaveAttribute('aria-pressed', 'true');
    expect(player).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(boss);
    expect(boss).toHaveAttribute('aria-pressed', 'false');
    expect(player).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(player);
    await userEvent.click(boss);
    expect(player).toHaveAttribute('aria-pressed', 'false');
    expect(boss).toHaveAttribute('aria-pressed', 'true');
    view.rerender(<ReplayControls {...controls} viewMode="2d" />);
    expect(screen.getByRole('button', { name: t('replay.effects') })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the renderer and remembers the 3D performance preference without showing it in 2D', async () => {
    const key = 'openlogs.replay3dQuality';
    const previous = localStorage.getItem(key);
    localStorage.removeItem(key);
    try {
      const name = t('replay.sceneQuality');
      const view = render(<ReplayTab />);
      expect(screen.queryByRole('combobox', { name })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: '3D' }));
      const control = screen.getByRole('combobox', { name });
      expect(control).toHaveValue('auto');
      expect(await screen.findByLabelText('3D scene test')).toHaveTextContent('auto');
      await waitFor(() => expect(control).toHaveAttribute('title', t('replay.sceneRenderer', { renderer: 'Example WebGL renderer' })));

      await userEvent.selectOptions(control, 'smooth');
      expect(screen.getByLabelText('3D scene test')).toHaveTextContent('smooth');
      expect(localStorage.getItem(key)).toBe('smooth');
      await userEvent.click(screen.getByRole('button', { name: '2D' }));
      expect(screen.queryByRole('combobox', { name })).toBeNull();

      view.unmount();
      render(<ReplayTab />);
      await userEvent.click(screen.getByRole('button', { name: '3D' }));
      expect(screen.getByRole('combobox', { name })).toHaveValue('smooth');
    } finally {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  });

  it('space toggles play and arrows jump five seconds', async () => {
    useApp.setState({ replay: { ...initialState().replay, time: 60_000 } });
    render(<ReplayTab />);
    screen.getByRole('region', { name: 'Replay' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(replay().time).toBe(65_000);
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(replay().time).toBe(55_000);
    await userEvent.keyboard(' ');
    expect(replay().playing).toBe(true);
    await userEvent.keyboard(' ');
    expect(replay().playing).toBe(false);
  });

  it('arrow keys and space in the meter category stay with the menu', async () => {
    useApp.setState({ replay: { ...initialState().replay, time: 60_000 } });
    render(<ReplayTab />);
    screen.getByRole('combobox', { name: t('replay.meterCategory') }).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowLeft} ');
    expect(replay()).toMatchObject({ time: 60_000, playing: false });
  });

  it('a held space toggles play only once', () => {
    render(<ReplayTab />);
    const region = screen.getByRole('region', { name: 'Replay' });
    fireEvent.keyDown(region, { key: ' ' });
    fireEvent.keyDown(region, { key: ' ', repeat: true });
    expect(replay().playing).toBe(true);
    fireEvent.keyDown(region, { key: ' ' });
    expect(replay().playing).toBe(false);
  });

  describe('timeline', () => {
    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1_000, 26));
      Object.defineProperty(Element.prototype, 'setPointerCapture', { value: () => {}, configurable: true });
    });
    afterEach(() => {
      vi.restoreAllMocks();
      delete (Element.prototype as Partial<Element>).setPointerCapture;
    });

    it('clicking the timeline seeks', async () => {
      useApp.setState({ range: { startMs: 60_000, endMs: 180_000 } });
      render(<ReplayTab />);
      await userEvent.pointer({ keys: '[MouseLeft]', target: screen.getByRole('slider', { name: 'Timeline' }), coords: { clientX: 500, clientY: 13 } });
      expect(replay().time).toBe(120_000);
    });

    it('dragging and the wheel on the timeline seek', () => {
      render(<ReplayTab />);
      const timeline = screen.getByRole('slider', { name: 'Timeline' });
      fireEvent.pointerDown(timeline, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 100 });
      fireEvent.pointerMove(timeline, { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 250 });
      fireEvent.pointerUp(timeline, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 250 });
      expect(replay().time).toBe(75_000);
      fireEvent.pointerMove(timeline, { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: 900 });
      expect(replay().time).toBe(75_000);
      expect(fireEvent.wheel(timeline, { deltaY: 100 })).toBe(false);
      expect(replay().time).toBe(76_000);
      useApp.getState().setReplayTime(0);
      expect(fireEvent.wheel(timeline, { deltaY: -100 })).toBe(true);
    });

    it('scrubber shades after the cut and End seeks to it', () => {
      const overview = { ...overviewFixture, timeline: { ...overviewFixture.timeline, cutoffMs: 130_320 } };
      const seek = vi.fn();
      useApp.setState({ overview, deathCutoff: 3, setReplayTime: seek, replay: { ...initialState().replay, time: 130_321 } });
      render(<ReplayTab />);
      const timeline = screen.getByRole('slider', { name: 'Timeline' });
      expect(within(timeline).getByText('not analysed · 2:49')).toBeInTheDocument();
      fireEvent.keyDown(timeline, { key: 'End' });
      expect(seek).toHaveBeenLastCalledWith(130_321);
      // At the cut the wheel scrolls the page again.
      expect(fireEvent.wheel(timeline, { deltaY: 100 })).toBe(true);
    });

    it('both arrow pairs seek once and page keys jump by one tenth', () => {
      render(<ReplayTab />);
      const timeline = screen.getByRole('slider', { name: 'Timeline' });
      fireEvent.keyDown(timeline, { key: 'ArrowUp' });
      expect(replay().time).toBe(5_000);
      fireEvent.keyDown(timeline, { key: 'ArrowRight' });
      expect(replay().time).toBe(10_000);
      fireEvent.keyDown(timeline, { key: 'PageUp' });
      expect(replay().time).toBe(40_000);
    });
  });

  it('leaving the replay pauses it unless the split keeps it on screen', () => {
    const alone = render(<ReplayTab />);
    useApp.getState().toggleReplayPlay();
    alone.unmount();
    expect(replay().playing).toBe(false);

    useApp.setState({ replay: { ...replay(), split: true } });
    const beside = render(<ReplayTab />);
    useApp.getState().toggleReplayPlay();
    beside.unmount();
    expect(replay().playing).toBe(true);
    useApp.getState().toggleReplayPlay();
  });

  it('the compact pane starts the meter and the unit frame collapsed and expands on click', async () => {
    useApp.setState({ replay: { ...initialState().replay, selected: 1 } });
    render(<ReplayTab compact />);
    const caption = screen.getByRole('button', { name: t('replay.unitFrames') });
    expect(caption).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: t('replay.meter') })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', { name: 'Talwyn' })).toBeNull();
    await userEvent.click(caption);
    expect(screen.getByRole('group', { name: 'Talwyn' })).toBeInTheDocument();
  });

  it('a short stage starts the raid frames collapsed and they still expand', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 1500, height: 400 }));
    render(<ReplayTab />);
    const caption = screen.getByRole('button', { name: t('replay.raidFrames') });
    expect(caption).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: t('replay.meter') })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(caption);
    expect(caption).toHaveAttribute('aria-expanded', 'true');
  });

  it('turns the HUD dense while the measured stage is shorter than 800 px and keeps the open panels open', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 1500, height: 900 }));
    const resized: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resized.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    try {
      render(<ReplayTab />);
      const region = screen.getByRole('region', { name: 'Replay' });
      expect(region).not.toHaveAttribute('data-dense');

      const short = DOMRect.fromRect({ width: 1500, height: 700 });
      rect.mockReturnValue(short);
      act(() => resized.forEach((callback) => callback([{ contentRect: short } as ResizeObserverEntry], {} as ResizeObserver)));
      expect(region).toHaveAttribute('data-dense');
      expect(screen.getByRole('button', { name: t('replay.raidFrames') })).toHaveAttribute('aria-expanded', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('the wheel scrolls an overflowing legend sideways', () => {
    render(<ReplayTab />);
    const legend = screen.getByRole('group', { name: 'Legend' });
    Object.defineProperties(legend, { scrollWidth: { value: 900 }, clientWidth: { value: 300 } });
    expect(fireEvent.wheel(legend, { deltaY: 120 })).toBe(false);
    expect(legend.scrollLeft).toBe(120);
  });

  it('shows a notice without advanced logging', () => {
    useApp.setState({ replayData: { ...replayFixture, advancedLogging: false } });
    render(<ReplayTab />);
    expect(screen.getByRole('heading', { name: 'No positions in this log' })).toBeInTheDocument();
    expect(screen.queryByRole('application', { name: 'Replay stage' })).toBeNull();
  });

  it('explains that an advanced log still needs positions and offers a way back', async () => {
    const setTab = vi.fn();
    useApp.setState({ replayData: { ...replayFixture, tracks: [] }, setTab });
    render(<ReplayTab />);
    expect(screen.getByText(t('replay.noSamplesHint'))).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: t('replay.backToOverview') }));
    expect(setTab).toHaveBeenCalledWith('overview');
  });

  it('announces loading and keeps replay load errors retryable', async () => {
    const loadReplay = vi.fn();
    useApp.setState({ replayData: null, loadReplay });
    render(<ReplayTab />);
    expect(screen.getByRole('status')).toHaveTextContent(t('replay.loading'));
    act(() => useApp.setState({ replayError: 'Unable to read the log.' }));
    expect(screen.getByRole('alert')).toHaveTextContent(t('replay.loadErrorTitle'));
    await userEvent.click(screen.getByRole('button', { name: t('replay.retry') }));
    expect(loadReplay).toHaveBeenCalledTimes(2);
  });

  it('legend click hides a unit', async () => {
    render(<ReplayTab />);
    await userEvent.click(within(screen.getByRole('group', { name: 'Legend' })).getByRole('button', { name: 'Orsek' }));
    expect(replay().filters.hidden).toContain(3);
  });
});

import { type KeyboardEvent, type ReactNode, type RefObject, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EffectInstance, ReplayData } from '../../api/types';
import { isClassicRaidGame } from '../../classicRaidData';
import { t } from '../../i18n/i18n';
import { readStored, writeStored } from '../../storage';
import { analysedEndMs, replaySplitShown, useApp } from '../../store';
import { rangeWindow } from '../views/zoomGeometry';
import { BossFrames } from './BossFrames';
import { EffectList } from './EffectList';
import { indexHud } from './hudIndex';
import { replayFloorAt, replayFloors } from './mapArt';
import { Meter } from './Meter';
import { RaidFrames } from './RaidFrames';
import { ReplayControls, replayNow } from './ReplayControls';
import { ReplayLegend } from './ReplayLegend';
import type { ReplayOrbitControls } from './ReplayScene3D';
import { type ReplayCameraControls, ReplayStage } from './ReplayStage';
import { sceneEnvironment } from './scene3dAssets';
import type { SceneQuality } from './scene3dPresentation';
import { UnitFrames } from './UnitFrames';

const JUMP_MS = 5_000;
/** Below this stage height the raid frames start collapsed, so the meter keeps a usable height. */
const SHORT_STAGE_PX = 560;
/** The stage width below which the unit frames stack above the raid frames (the `.hud-bottom` container query). */
const NARROW_STAGE_PX = 1160;
/** Below this stage height the HUD takes its dense sizes (`data-dense`). */
const DENSE_STAGE_PX = 800;
const COMPACT_HUD_PX = 600;
const SCENE_QUALITY_KEY = 'replay3dQuality';
const ReplayScene3D = lazy(() => import('./ReplayScene3D'));

type StageFit = { short: boolean; shortAndNarrow: boolean; narrow: boolean };

/** Whether the stage is short enough for the dense HUD, measured whenever the stage resizes. */
function useDenseStage(plot: RefObject<HTMLDivElement | null>): boolean {
  const [dense, setDense] = useState(false);
  useLayoutEffect(() => {
    const element = plot.current;
    if (!element) return;
    const measure = () => {
      const { height } = element.getBoundingClientRect();
      setDense(height > 0 && height < DENSE_STAGE_PX);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [plot]);
  return dense;
}

/**
 * The pull's replay: the strip with `rangePanel` and the legend, stage and controls; loads its bundle on first show. `compact` is the
 * split pane: no legend, filters or layers. Leaving it pauses playback unless the split still shows the replay.
 */
export function ReplayTab({ compact = false, rangePanel }: { compact?: boolean; rangePanel?: ReactNode }) {
  const data = useApp((s) => s.replayData);
  const error = useApp((s) => s.replayError);
  const loadReplay = useApp((s) => s.loadReplay);
  const setTab = useApp((s) => s.setTab);
  const setReplaySplit = useApp((s) => s.setReplaySplit);

  useEffect(() => {
    if (!data && !error) void loadReplay();
  }, [data, error, loadReplay]);

  useEffect(
    () => () => {
      const state = useApp.getState();
      if (state.replay.playing && !replaySplitShown(state)) state.toggleReplayPlay();
    },
    [],
  );

  if (data?.advancedLogging && !error && data.tracks.some((track) => track.t.length > 0)) {
    return <ReplayPanel data={data} compact={compact} rangePanel={rangePanel} />;
  }
  return (
    <>
      {rangePanel && <div className="replay-strip">{rangePanel}</div>}
      {error ? (
        <section className="panel replay-notice replay-notice-error">
          <div role="alert">
            <h2>{t('replay.loadErrorTitle')}</h2>
            <p>{t('replay.failed', { reason: error })}</p>
          </div>
          <button type="button" className="btn btn-accent" onClick={() => void loadReplay()}>{t('replay.retry')}</button>
        </section>
      ) : !data ? (
        <div className="panel replay-notice replay-notice-loading" role="status">
          <span className="replay-spinner" aria-hidden="true" />
          {t('replay.loading')}
        </div>
      ) : (
        <section className="panel replay-notice">
          <h2>{t('replay.noPositions')}</h2>
          <p>{t(data.advancedLogging ? 'replay.noSamplesHint' : 'replay.noPositionsHint')}</p>
          <button type="button" className="btn" onClick={() => compact ? setReplaySplit(false) : void setTab('overview')}>
            {t(compact ? 'replay.closePane' : 'replay.backToOverview')}
          </button>
        </section>
      )}
    </>
  );
}

function ReplayPanel({ data, compact, rangePanel }: { data: ReplayData; compact: boolean; rangePanel: ReactNode }) {
  const game = useApp((s) => s.log?.game?.kind ?? s.log?.dataGame ?? 'retail');
  const range = useApp((s) => s.range);
  const overview = useApp((s) => s.overview);
  const setReplayTime = useApp((s) => s.setReplayTime);
  const toggleReplayPlay = useApp((s) => s.toggleReplayPlay);
  const [highlight, setHighlight] = useState<number[] | null>(null);
  const [selectedEffect, setSelectedEffect] = useState<EffectInstance | null>(null);
  const floors = useMemo(() => isClassicRaidGame(game) ? replayFloors(data) : [], [data, game]);
  const [floorSelection, setFloorSelection] = useState<{ data: ReplayData; floor: number | undefined }>();
  const floor = floorSelection?.data === data ? floorSelection.floor : undefined;
  const floorAt = useMemo(() => floors.length > 1 ? replayFloorAt(data) : undefined, [data, floors]);
  const activeFloor = useApp((s) => floor ?? floorAt?.(s.replay.time));
  const hud = useMemo(() => indexHud(data), [data]);
  const plot = useRef<HTMLDivElement>(null);
  const cameraControls = useRef<ReplayCameraControls | null>(null);
  const orbitControls = useRef<ReplayOrbitControls | null>(null);
  const [viewMode, setViewMode] = useState<'2d' | '3d'>(() =>
    sceneEnvironment(data, game)?.directory === 'replay3d-forever-raids' ? '3d' : '2d');
  const [sceneQuality, setSceneQuality] = useState<SceneQuality>(() => readStored(SCENE_QUALITY_KEY) === 'smooth' ? 'smooth' : 'auto');
  const [rendererName, setRendererName] = useState('');
  const [sceneUnavailable, setSceneUnavailable] = useState(false);
  const [sceneInUse, setSceneInUse] = useState(false);
  const fallBackToMap = useCallback(() => {
    setSceneUnavailable(true);
    setViewMode('2d');
  }, []);
  const [fit, setFit] = useState<StageFit | null>(null);
  const dense = useDenseStage(plot);
  const bounds = rangeWindow(range, data.durationMs);
  const { startMs, endMs } = bounds;
  const limitMs = overview && overview.timeline.cutoffMs !== null ? Math.min(endMs, analysedEndMs(overview)) : endMs;

  useLayoutEffect(() => {
    const { width, height } = plot.current?.getBoundingClientRect() ?? { width: 0, height: 0 };
    // A stage that is not laid out yet has no height to fit.
    const short = height > 0 && height < SHORT_STAGE_PX;
    setFit({ short, shortAndNarrow: short && width <= NARROW_STAGE_PX, narrow: width > 0 && width <= COMPACT_HUD_PX });
  }, []);

  useEffect(() => {
    const { time } = useApp.getState().replay;
    if (time < startMs || time > limitMs) setReplayTime(time);
  }, [startMs, limitMs, setReplayTime]);

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey || (event.target instanceof Element && event.target.closest('button, input, select, textarea, a[href]'))) return;
    if (event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) toggleReplayPlay();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      setReplayTime(replayNow() + (event.key === 'ArrowRight' ? JUMP_MS : -JUMP_MS));
    }
  }

  return (
    <>
      {!compact && (
        <div className="replay-strip">
          {rangePanel}
          <ReplayLegend data={data} highlight={highlight} onHighlight={setHighlight} />
        </div>
      )}
      <section
        className={compact ? 'panel replay replay-compact' : 'panel replay'}
        aria-label={t('replay.region')}
        data-dense={dense || undefined}
        tabIndex={0}
        onKeyDown={onKey}
      >
        <div className="replay-plot" ref={plot}>
          {viewMode === '3d' ? (
            <Suspense fallback={<div className="scene3d-loading" role="status">{t('replay.scene3dLoading')}</div>}>
              <ReplayScene3D data={data} hud={hud} floor={activeFloor} highlight={highlight} selectedEffect={selectedEffect} cameraControls={cameraControls} orbitControls={orbitControls}
                quality={sceneQuality} onRenderer={setRendererName} onUnavailable={fallBackToMap} onScene={setSceneInUse} />
            </Suspense>
          ) : <ReplayStage data={data} floor={activeFloor} highlight={highlight} selectedEffect={selectedEffect} cameraControls={cameraControls} />}
          {fit && (
            <div className="hud-layout">
              <Meter hud={hud} bounds={{ startMs, endMs: limitMs }} defaultCollapsed={compact || fit.narrow} />
              <div className="hud-side">
                <BossFrames hud={hud} defaultCollapsed={fit.narrow} />
                  <EffectList hud={hud} selected={selectedEffect} onSelect={setSelectedEffect} defaultCollapsed={compact} />
              </div>
              <div className="hud-bottom">
                <RaidFrames hud={hud} defaultCollapsed={compact || fit.short} />
                <UnitFrames hud={hud} defaultCollapsed={compact || fit.shortAndNarrow} />
              </div>
            </div>
          )}
        </div>
        {sceneUnavailable && <div className="scene3d-unavailable muted" role="status">{t('replay.scene3dUnavailable')}</div>}
        <ReplayControls data={data} bounds={bounds} limitMs={limitMs} compact={compact} cameraControls={cameraControls}
          sceneQuality={sceneQuality} rendererName={rendererName}
          onSceneQuality={(quality) => {
            setSceneQuality(quality);
            writeStored(SCENE_QUALITY_KEY, quality);
          }}
          viewMode={viewMode} sceneUnavailable={sceneUnavailable} sceneInUse={sceneInUse}
          floor={floor} activeFloor={activeFloor} floors={floors} onFloor={(selected) => { setSceneInUse(false); setFloorSelection({ data, floor: selected }); }}
          onViewMode={(mode) => {
            if (mode !== viewMode) {
              setSceneInUse(false);
              setRendererName('');
              setViewMode(mode);
            }
          }} orbitControls={orbitControls} />
      </section>
    </>
  );
}

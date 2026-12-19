import type { CSSProperties, MouseEvent } from 'react';
import type { ReplayUnit } from '../../api/types';
import { formatPercent } from '../../i18n/format';
import { type MessageKey, t } from '../../i18n/i18n';
import { useApp } from '../../store';
import { gameClassColor } from '../overview/players';
import { AuraIcons } from './AuraIcons';
import { type HudIndex, healthShareAt, isDeadAt, raidFrameAuras, raidMarkerAt, unitLabel } from './hudIndex';
import { HudPanel } from './HudParts';
import { aurasAt, powerAt } from './playback';
import { powerColorVar } from './powerColors';
import { useReplayTime } from './useReplayTime';
import { MARKER_SYMBOLS, type MarkerSymbol, RAID_TARGET_MARKERS, markerColorVar, symbolPath } from './worldMarkers';

const AURA_PX = 14;
const MARKER_PX = 12;

const MARKER_NAMES: Record<MarkerSymbol, MessageKey> = {
  star: 'replay.markerStar',
  circle: 'replay.markerCircle',
  diamond: 'replay.markerDiamond',
  triangle: 'replay.markerTriangle',
  moon: 'replay.markerMoon',
  square: 'replay.markerSquare',
  cross: 'replay.markerCross',
  skull: 'replay.markerSkull',
};

const MARKER_PATHS = Object.fromEntries(MARKER_SYMBOLS.map((symbol) => [symbol, symbolPath(symbol)])) as Record<MarkerSymbol, string>;

function RaidMarker({ marker }: { marker: number }) {
  const look = RAID_TARGET_MARKERS[marker];
  if (!look) return null;
  return (
    <svg className="hud-raid-marker" width={MARKER_PX} height={MARKER_PX} viewBox="-8 -8 16 16" role="img" aria-label={t(MARKER_NAMES[look.symbol])}>
      <path d={MARKER_PATHS[look.symbol]} style={{ fill: `var(${markerColorVar(look.symbol)})` }} />
    </svg>
  );
}

interface RaidFrameProps {
  hud: HudIndex;
  unit: ReplayUnit;
  time: number;
  selected: boolean;
  onSelect: () => void;
}

function RaidFrame({ hud, unit, time, selected, onSelect }: RaidFrameProps) {
  const name = unitLabel(unit);
  const dead = isDeadAt(hud, unit.actor, time);
  const health = healthShareAt(hud, unit.actor, time);
  const fill = dead ? 0 : health?.percent == null ? null : Math.min(100, Math.max(0, health.percent));
  const power = powerAt(hud, unit.actor, time);
  const powerFill = power ? Math.min(100, Math.max(0, (power.current / power.max) * 100)) : 0;
  const player = hud.roster.get(unit.actor);
  const marker = raidMarkerAt(hud, unit.actor, time);
  const { debuffs, buffs } = raidFrameAuras(aurasAt(hud.auras.get(unit.actor) ?? [], unit.actor, time));
  const status = [dead ? t('replay.dead') : null, hud.positioned.has(unit.actor) ? null : t('replay.noPosition')].filter((text) => text !== null);
  const classes = ['hud-raid-frame', selected ? 'on' : '', dead ? 'dead' : '', fill === null ? 'unknown' : ''].filter(Boolean).join(' ');
  const selectOnMouseClick = (event: MouseEvent) => {
    if ((event.nativeEvent as PointerEvent).pointerType !== 'touch') onSelect();
  };
  return (
    <div role="group" aria-label={name} className={classes}
      style={{ '--raid-class': gameClassColor(player?.classToken ?? null, '#8796a8') } as CSSProperties}>
      {fill !== null && <span className="hud-raid-fill" style={{ width: `${fill}%` }}
        role="meter" aria-label={t('replay.health')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fill}
        aria-valuetext={formatPercent(fill)} />}
      <div className="hud-raid-head">
        {(player?.role === 'tank' || player?.role === 'healer') && (
          <svg className={`hud-raid-role ${player.role}`} width="12" height="12" viewBox="0 0 12 12" role="img" aria-label={t(`role.short.${player.role}`)}>
            {player.role === 'tank'
              ? <path d="M6 1 10 2.5v3c0 2.2-1.6 4.1-4 5.5C3.6 9.6 2 7.7 2 5.5v-3L6 1Z" />
              : <path d="M4.5 1.5h3v3h3v3h-3v3h-3v-3h-3v-3h3z" />}
          </svg>
        )}
        <button type="button" className="hud-raid-select" aria-pressed={selected} onClick={onSelect}
          title={`${name} · ${fill === null ? t('replay.unknownHealth') : formatPercent(fill)}`}>
          <span>{name}</span>
        </button>
        {marker !== null && <RaidMarker marker={marker} />}
      </div>
      {power && !dead && (
        <span className="hud-raid-power" aria-hidden="true">
          <span style={{ width: `${powerFill}%`, background: powerColorVar(power.powerType) }} />
        </span>
      )}
      {status.length > 0 && <span className="hud-raid-status">{status.join(t('replay.separator'))}</span>}
      {/* The icons take the pointer for their tooltips, so a mouse click on one is forwarded; a tap opens its tooltip. */}
      <div className="hud-raid-auras" onClick={selectOnMouseClick}>
        <div>
          <AuraIcons hud={hud} auras={debuffs} time={time} label={t('replay.debuffs')} size={AURA_PX} />
        </div>
        <div>
          <AuraIcons hud={hud} auras={buffs} time={time} label={t('replay.buffs')} size={AURA_PX} />
        </div>
      </div>
    </div>
  );
}

/** Bottom left: the players by role and name in five columns; a click selects one, a second click clears it. */
export function RaidFrames({ hud, defaultCollapsed = false }: { hud: HudIndex; defaultCollapsed?: boolean }) {
  const time = useReplayTime();
  const selected = useApp((s) => s.replay.selected);
  const selectReplayUnit = useApp((s) => s.selectReplayUnit);
  if (hud.players.length === 0) return null;
  return (
    <HudPanel label={t('replay.raidFrames')} className="hud-raid" defaultCollapsed={defaultCollapsed}>
      <div className="hud-raid-grid">
        {hud.players.map((unit) => (
          <RaidFrame key={unit.actor} hud={hud} unit={unit} time={time} selected={unit.actor === selected} onSelect={() => selectReplayUnit(unit.actor === selected ? null : unit.actor)} />
        ))}
      </div>
    </HudPanel>
  );
}

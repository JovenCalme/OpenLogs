import type { CSSProperties } from 'react';
import type { ReplayUnit } from '../../api/types';
import { formatAmount, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { classIcon, specIcon } from '../../icons';
import { useApp } from '../../store';
import { BossTile } from '../BossTile';
import { GameIcon, MonogramTile } from '../GameIcon';
import { classColor, gameClassColor } from '../overview/players';
import { formatPower, powerInGameUnits, powerName } from '../resources/powerNames';
import { AuraIcons } from './AuraIcons';
import { type AuraHolder, ownPlayerOf, shownAuras } from './auraFilter';
import { CastBar } from './CastBar';
import { type HudIndex, healthShareAt, isDeadAt, unitLabel } from './hudIndex';
import { HealthBar, HudPanel, healthText } from './HudParts';
import { aurasAt, powerAt, targetAt } from './playback';
import { powerColorVar, powerTextVar } from './powerColors';
import { useReplayTime } from './useReplayTime';

const AURA_PX = 18;

function unitPlayer(hud: HudIndex, unit: ReplayUnit) {
  return hud.roster.get(unit.kind === 'pet' ? (unit.owner ?? -1) : unit.actor);
}

const enemy = (unit: ReplayUnit) => unit.kind === 'boss' || unit.kind === 'add';
const healthColor = (hud: HudIndex, unit: ReplayUnit) => ({
  '--unit-health-fill': enemy(unit) ? 'var(--hp-boss)' : gameClassColor(unitPlayer(hud, unit)?.classToken ?? null, 'var(--hp-fill)'),
} as CSSProperties);

const share = (current: number, max: number) => (max > 0 ? Math.min(100, Math.max(0, (current / max) * 100)) : 0);

const valueOfMax = (current: number, max: number) => t('replay.valueOfMax', { current: formatAmount(current), max: formatAmount(max) });
const powerValueOfMax = (powerType: number, current: number, max: number) =>
  t('replay.valueOfMax', { current: formatPower(powerType, current), max: formatPower(powerType, max) });

function UnitIdentity({ hud, unit, dead, onSelect, compact = false }: { hud: HudIndex; unit: ReplayUnit; dead: boolean; onSelect?: () => void; compact?: boolean }) {
  const player = unitPlayer(hud, unit);
  const color = dead || !player ? undefined : classColor(player.classToken);
  const spec = localizeSpecName(hud.roster.get(unit.actor)?.specName);
  const name = unitLabel(unit);
  const iconName = unit.specIcon ?? player?.specIcon;
  const classId = unit.classId ?? player?.classId;
  const icon = iconName ? specIcon(iconName) : classId != null ? classIcon(classId) : null;
  const size = compact ? 20 : 28;
  const content = (
    <>
      {name}
      {dead ? (
        <span className="hud-frame-status">{`${t('replay.separator')}${t('replay.dead')}`}</span>
      ) : (
        spec && <span className="hud-frame-status">{`${t('replay.separator')}${spec}`}</span>
      )}
    </>
  );
  return (
    <div className="hud-unit-identity">
      <span className={compact ? 'hud-unit-portrait small' : 'hud-unit-portrait'} aria-hidden="true">
        {unit.kind === 'boss' ? <BossTile encounterId={hud.data.encounterId} name={name} npcId={unit.npcId} />
          : icon ? <GameIcon icon={icon} name={name} size={size} /> : <MonogramTile name={name} size={size} />}
      </span>
      {onSelect ? (
        <button type="button" className="hud-frame-name hud-frame-pick" title={name} style={{ color }} onClick={onSelect}>
          {content}
        </button>
      ) : (
        <span className="hud-frame-name" title={name} style={{ color }}>
          {content}
        </span>
      )}
    </div>
  );
}

function BigFrame({ hud, unit, time, label, ownPlayer, onSelect }: { hud: HudIndex; unit: ReplayUnit; time: number; label: string; ownPlayer: number | null; onSelect?: () => void }) {
  const allAuras = useApp((s) => s.replay.allAuras);
  const dead = isDeadAt(hud, unit.actor, time);
  const health = healthShareAt(hud, unit.actor, time);
  const power = powerAt(hud, unit.actor, time);
  const holder: AuraHolder = enemy(unit) ? 'enemy' : 'player';
  const auras = shownAuras(aurasAt(hud.auras.get(unit.actor) ?? [], unit.actor, time), holder, ownPlayer, allAuras).sort((a, b) => a.startMs - b.startMs);
  const healthFill = dead || !health ? 0 : share(health.current, health.max);
  return (
    <div role="group" aria-label={label} className="hud-frame hud-unit-frame" style={healthColor(hud, unit)}>
      <div className="hud-unit-auras">
        <AuraIcons hud={hud} auras={auras.filter((aura) => aura.buff)} time={time} label={t('replay.buffs')} size={AURA_PX} />
        <AuraIcons hud={hud} auras={auras.filter((aura) => !aura.buff)} time={time} label={t('replay.debuffs')} size={AURA_PX} />
      </div>
      <UnitIdentity hud={hud} unit={unit} dead={dead} onSelect={onSelect} />
      <div className="hud-bar hud-bar-health" style={{ '--fill': `${healthFill}%` } as CSSProperties}>
        <HealthBar percent={dead ? 0 : (health?.percent ?? null)} tone="unit" />
        {health && !dead && (
          <div className="hud-bar-text hud-unit-health-text num">
            <span>{valueOfMax(health.current, health.max)}</span>
            {health.percent !== null && <span>{formatPercent(health.percent)}</span>}
          </div>
        )}
      </div>
      {power && !dead && (
        <div className="hud-bar hud-bar-power" style={{ '--fill': `${share(power.current, power.max)}%`, '--bar-text-fill': powerTextVar(power.powerType) } as CSSProperties}>
          <div
            className="hud-power"
            role="meter"
            aria-label={powerName(power.powerType)}
            aria-valuemin={0}
            aria-valuemax={powerInGameUnits(power.powerType, power.max)}
            aria-valuenow={powerInGameUnits(power.powerType, power.current)}
            aria-valuetext={powerValueOfMax(power.powerType, power.current, power.max)}
          >
            <span style={{ width: `${share(power.current, power.max)}%`, background: powerColorVar(power.powerType) }} />
          </div>
          <div className="hud-bar-text num">
            <span>{powerValueOfMax(power.powerType, power.current, power.max)}</span>
            <span>{powerName(power.powerType)}</span>
          </div>
        </div>
      )}
      <CastBar hud={hud} actor={unit.actor} time={time} />
    </div>
  );
}

function TargetOfTarget({ hud, unit, time, onSelect }: { hud: HudIndex; unit: ReplayUnit; time: number; onSelect: () => void }) {
  const dead = isDeadAt(hud, unit.actor, time);
  const health = healthShareAt(hud, unit.actor, time);
  return (
    <div role="group" aria-label={t('replay.targetOfTarget')} className="hud-frame hud-unit-tot" style={healthColor(hud, unit)}>
      <span className="hud-unit-caption">{t('replay.targetOfTarget')}</span>
      <UnitIdentity hud={hud} unit={unit} dead={dead} onSelect={onSelect} compact />
      <HealthBar percent={dead ? 0 : (health?.percent ?? null)} tone="unit" />
      {health && !dead && <span className="hud-frame-hp num">{healthText(health)}</span>}
    </div>
  );
}

/** Bottom centre: the selected unit, its target and the target's target. */
export function UnitFrames({ hud, defaultCollapsed = false }: { hud: HudIndex; defaultCollapsed?: boolean }) {
  const time = useReplayTime();
  const selected = useApp((s) => s.replay.selected);
  const selectReplayUnit = useApp((s) => s.selectReplayUnit);
  const allAuras = useApp((s) => s.replay.allAuras);
  const setAllAuras = useApp((s) => s.setReplayAllAuras);
  const unit = selected === null ? undefined : hud.units.get(selected);
  if (!unit) return null;
  const targetId = targetAt(hud, unit.actor, time);
  const target = targetId === null ? undefined : hud.units.get(targetId);
  const targetsTargetId = target ? targetAt(hud, target.actor, time) : null;
  const targetsTarget = targetsTargetId === null ? undefined : hud.units.get(targetsTargetId);
  const ownPlayer = ownPlayerOf(hud, selected);
  return (
    <HudPanel
      label={t('replay.unitFrames')}
      className="hud-unit"
      defaultCollapsed={defaultCollapsed}
      captionBelow
      captionAside={
        <div className="replay-seg hud-unit-aura-switch">
          <button type="button" className={allAuras ? 'on' : undefined} aria-pressed={allAuras} onClick={() => setAllAuras(!allAuras)}>
            {t('replay.allAuras')}
          </button>
        </div>
      }
    >
      <div className="hud-unit-row">
        <BigFrame hud={hud} unit={unit} time={time} label={unitLabel(unit)} ownPlayer={ownPlayer} />
        {targetsTarget && <TargetOfTarget hud={hud} unit={targetsTarget} time={time} onSelect={() => selectReplayUnit(targetsTarget.actor)} />}
        {target && <BigFrame hud={hud} unit={target} time={time} label={t('replay.targetFrame')} ownPlayer={ownPlayer} onSelect={() => selectReplayUnit(target.actor)} />}
      </div>
    </HudPanel>
  );
}

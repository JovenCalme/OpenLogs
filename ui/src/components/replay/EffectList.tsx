import { useMemo } from 'react';
import type { EffectInstance } from '../../api/types';
import { foreverSpellInfo } from '../../foreverAssets';
import { formatSeconds } from '../../i18n/format';
import { locale, t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { spellIcon } from '../../icons';
import { useApp } from '../../store';
import { localizedSpellLabel } from '../../spellLocalization';
import { AuraSpellCard } from '../auras/AuraSpellCard';
import { AuraTip, useAuraTip } from '../auras/AuraTip';
import { GameIcon } from '../GameIcon';
import { type EffectState, effectAreaLabel, effectMissingDirection, effectsAt } from './effects';
import { type HudIndex, unitLabel } from './hudIndex';
import { HudPanel } from './HudParts';
import { useReplayTime } from './useReplayTime';

const ICON_PX = 22;

const byKindThenStart = (a: EffectState, b: EffectState) => Number(a.effect.kind === 'harmful') - Number(b.effect.kind === 'harmful') || a.effect.startMs - b.effect.startMs;

function casterLabel(hud: HudIndex, caster: number): string | null {
  const unit = hud.units.get(caster);
  if (!unit) return null;
  const spec = localizeSpecName(hud.roster.get(caster)?.specName);
  return spec ? `${unitLabel(unit)}${t('replay.separator')}${spec}` : unitLabel(unit);
}

function Reached({ state }: { state: EffectState }) {
  const count = state.affected.length;
  if (state.effect.kind === 'harmful') return <span className="num">{t('replay.effectHit', { count })}</span>;
  const total = count + state.missing.length;
  return (
    <span className={state.missing.length > 0 ? 'num hud-effect-missing' : 'num'}>
      <span aria-hidden="true">{t('replay.effectReached', { count, total })}</span>
      <span className="sr-only">{t('replay.effectReachedLabel', { count, total })}</span>
    </span>
  );
}

function EffectRow({ state, name, caster, left, selected, onSelect }: {
  state: EffectState;
  name: string;
  caster: string | null;
  left: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const { effect } = state;
  const { anchor, handlers, id } = useAuraTip();
  return (
    <>
      <button
        type="button"
        className={`hud-effect hud-effect-${effect.category.replace('_', '-')}`}
        aria-pressed={selected}
        onClick={onSelect}
        {...handlers}
      >
        <GameIcon icon={spellIcon(effect.spellId)} size={ICON_PX} name={name} />
        <span className="hud-effect-text">
          <span className="hud-effect-name">{name}</span>
          {caster && <span className="hud-effect-caster">{caster}</span>}
        </span>
        <span className="hud-effect-facts">
          <span className="num">{formatSeconds(left)}</span>
          <Reached state={state} />
        </span>
      </button>
      {anchor && (
        <AuraTip anchor={anchor} id={id}>
          <AuraSpellCard spellId={effect.spellId} name={name} buff={effect.kind === 'beneficial'}>
            {caster && <span className="hud-aura-tip-source">{caster}</span>}
            <span>{effectAreaLabel(effect)}</span>
            {!state.center && <span>{t('replay.effectAnchorUnavailable')}</span>}
            {effectMissingDirection(effect, state.facing) && <span>{t('replay.effectDirectionUnavailable')}</span>}
            <span className="num">{t('replay.auraLeft', { time: formatSeconds(left) })}</span>
            <Reached state={state} />
          </AuraSpellCard>
        </AuraTip>
      )}
    </>
  );
}

interface Props {
  hud: HudIndex;
  selected: EffectInstance | null;
  onSelect: (effect: EffectInstance | null) => void;
  defaultCollapsed?: boolean;
}

/** Top right, under the boss frames: the effects up now with their caster, remaining time and how many players the log shows them reaching; a click highlights one on the stage, a second click clears it. */
export function EffectList({ hud, selected, onSelect, defaultCollapsed = false }: Props) {
  const time = useReplayTime();
  const effects = useApp((s) => s.replay.layers.effects);
  const forever = useApp((s) => (s.log?.game?.kind ?? s.log?.dataGame) === 'forever');
  const keys = useMemo(() => new Map(hud.data.effects.map((effect, i) => [effect, i])), [hud]);
  const states = effects ? effectsAt(hud.data, time).sort(byKindThenStart) : [];
  return (
    <HudPanel label={t('replay.activeEffects')} className="hud-effects" defaultCollapsed={defaultCollapsed} hidden={states.length === 0}>
      {states.map((state) => {
        const { effect } = state;
        const skill = forever ? foreverSpellInfo(effect.spellId) : undefined;
        const picked = effect === selected;
        return (
          <EffectRow
            key={keys.get(effect)}
            state={state}
            name={localizedSpellLabel(effect.spellId, (locale === 'zh-CN' ? skill?.name : skill?.nameEn)
              ?? hud.data.spells[effect.spellId]?.name ?? effect.name)}
            caster={casterLabel(hud, effect.caster)}
            left={effect.endMs - time}
            selected={picked}
            onSelect={() => onSelect(picked ? null : effect)}
          />
        );
      })}
    </HudPanel>
  );
}

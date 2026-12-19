import type { ReactNode } from 'react';
import type { Game } from '../../api/types';
import { isClassicRaidGame } from '../../classicRaidData';
import { t } from '../../i18n/i18n';
import { spellIcon } from '../../icons';
import { localizedSpellLabel } from '../../spellLocalization';
import { GameIcon } from '../GameIcon';
import { spellAreaLabel, spellCastRangeLabel, spellDescription, useSpellDetails } from './auraSpellDescriptions';

interface Props {
  spellId: number;
  name: string;
  game?: Game['kind'];
  buff?: boolean;
  children?: ReactNode;
}

/** Client skill data with any extra facts recorded by the combat log. */
export function AuraSpellCard({ spellId, name, game, buff, children }: Props) {
  const details = useSpellDetails(spellId, game, buff === undefined ? 'spell' : 'aura');
  const realm = game === 'retail' || game === 'forever' || isClassicRaidGame(game) ? game : game === undefined ? undefined : null;
  const spellName = localizedSpellLabel(spellId, details.name || name, realm);
  const description = spellDescription(details, buff !== undefined);
  const range = spellCastRangeLabel(details.castRange) || (!details.online && !details.pending && spellId > 0 ? t('auras.castRangeUnknown') : undefined);
  const area = spellAreaLabel(details.area);
  const facts = details.online?.facts ?? [];
  return (
    <>
      <div className="hud-aura-tip-head">
        <GameIcon name={spellName} icon={spellIcon(spellId)} size={28} />
        <div>
          <div className="hud-aura-tip-name">{spellName}</div>
          <div className="hud-aura-tip-kind">
            {buff !== undefined && <><span>{t(buff ? 'replay.auraBuff' : 'replay.auraDebuff')}</span> · </>}
            {t('auras.spellId', { id: spellId })}
          </div>
        </div>
      </div>
      <p className={`hud-aura-tip-description${description ? '' : ' muted'}`}>
        {description || t(details.pending ? 'auras.spellLoading' : 'raidAssets.noDescription')}
      </p>
      {description?.includes('…') && <span className="hud-aura-tip-kind">{t('auras.spellAmountContext')}</span>}
      {(range || area || children || facts.length > 0) && (
        <div className="hud-aura-tip-facts">
          {facts.map(fact => <span key={fact}>{fact}</span>)}
          {range && <span>{range}</span>}
          {area && <span>{area}</span>}
          {children}
        </div>
      )}
    </>
  );
}

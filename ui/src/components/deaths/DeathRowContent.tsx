import type { DeathRecap, PlayerRef } from '../../api/types';
import { formatEventTime } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { GameIcon, MonogramTile } from '../GameIcon';
import { classColor } from '../overview/players';
import { hitIcon, hitName } from '../reports/reportData';
import { hitSource } from './recapModel';

interface Props {
  death: DeathRecap;
  player: PlayerRef | undefined;
  spellName: (id: number) => string;
  hidePlayer?: boolean;
  hideAbility?: boolean;
  hideSource?: boolean;
  replayAtMs?: number;
}

export function DeathRowContent({ death, player, spellName, hidePlayer, hideAbility, hideSource, replayAtMs }: Props) {
  const { playerName, killingBlow } = death;
  const blow = killingBlow ? hitName(killingBlow, spellName) : '';
  // A filtered dimension is shared by every death in the list.
  const details = killingBlow
    ? [!hideAbility && blow, !hideSource && hitSource(killingBlow)].filter(Boolean).join(' · ')
    : t('deaths.noLethalHit');
  return (
    <>
      <span className="num dlink-time">{formatEventTime(death.t)}</span>
      {killingBlow ? <GameIcon name={blow} icon={hitIcon(killingBlow)} size={22} /> : <MonogramTile name={playerName} size={22} />}
      <span className="dlink-text">
        {!hidePlayer && <span className="dlink-name" style={{ color: classColor(player?.classToken ?? null) }} title={playerName}>{playerName}</span>}
        <span className="dlink-blow" title={details}>{details}</span>
        {replayAtMs !== undefined && <span className="dlink-replay">{t('replay.at', { time: formatEventTime(replayAtMs) })}</span>}
      </span>
    </>
  );
}

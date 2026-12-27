import type { PlayerRef, Role } from '../../api/types';
import { classIcon, specIcon } from '../../icons';
import { t } from '../../i18n/i18n';
import { rolePaths } from './rolePaths';
import { GameIcon, MonogramTile } from '../GameIcon';
import { classColor, roleTitle } from '../overview/players';

/**
 * A player's icon: the spec icon, the class icon when the spec is unknown, else the monogram tile of
 * the name.
 */
export function PlayerIcon({ player, size = 22 }: { player: PlayerRef | undefined; size?: number }) {
  const name = player?.name ?? t('report.unknownPlayer');
  if (player?.specIcon != null) return <GameIcon icon={specIcon(player.specIcon)} fallbackIcon={player.classId == null ? undefined : classIcon(player.classId)} size={size} name={name} />;
  if (player?.classId != null) return <GameIcon icon={classIcon(player.classId)} size={size} name={name} />;
  return <MonogramTile name={name} size={size} />;
}

/** A player in a row: icon and the name in the class colour, with a tooltip since rows cut a long name off. */
export function PlayerName({ player, size = 22, showRole = false }: { player: PlayerRef | undefined; size?: number; showRole?: boolean | 'before' }) {
  if (!player) return <span className="player-name">{t('report.unknownPlayer')}</span>;
  const name = player.name;
  return (
    <span className="player-name">
      {showRole === 'before' && player.role && <PlayerRoleIcon role={player.role} />}
      <PlayerIcon player={player} size={size} />
      <span className="player-name-text" style={{ color: classColor(player.classToken) }} title={name}>
        {name}
      </span>
      {showRole === true && player.role && <PlayerRoleIcon role={player.role} />}
    </span>
  );
}

export function PlayerRoleIcon({ role }: { role: Role }) {
  const title = roleTitle(role);
  return <svg className={`player-role-icon ${role}`} viewBox="0 0 16 16" role="img" aria-label={title}>
    <title>{title}</title>
    <path d={rolePaths[role]} />
  </svg>;
}

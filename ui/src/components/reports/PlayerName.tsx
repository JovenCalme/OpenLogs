import type { PlayerRef, Role } from '../../api/types';
import { classIcon, specIcon } from '../../icons';
import { t } from '../../i18n/i18n';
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
export function PlayerName({ player, size = 22, showRole = false }: { player: PlayerRef | undefined; size?: number; showRole?: boolean }) {
  if (!player) return <span className="player-name">{t('report.unknownPlayer')}</span>;
  const name = player.name;
  return (
    <span className="player-name">
      <PlayerIcon player={player} size={size} />
      <span className="player-name-text" style={{ color: classColor(player.classToken) }} title={name}>
        {name}
      </span>
      {showRole && player.role && <PlayerRoleIcon role={player.role} />}
    </span>
  );
}

export function PlayerRoleIcon({ role }: { role: Role }) {
  const title = roleTitle(role);
  return <svg className={`player-role-icon ${role}`} viewBox="0 0 16 16" role="img" aria-label={title}>
    <title>{title}</title>
    {role === 'tank' ? <path d="M8 1.5 13.5 4v4c0 3-2.2 5-5.5 6.5C4.7 13 2.5 11 2.5 8V4L8 1.5Z" />
      : role === 'healer' ? <path d="M6.5 2h3v4.5H14v3H9.5V14h-3V9.5H2v-3h4.5V2Z" />
      : <path d="m12.8 2.1 1.1 1.1-1 4.2-5.3 5.3-1.3-1.3-2 2-1.7-1.7 2-2-1.3-1.3 5.3-5.3 4.2-1Z" />}
  </svg>;
}

import type { Game } from '../api/types';
import { t } from '../i18n/i18n';

export function gameName(game: Game | null): string {
  if (game === null) return t('game.unknown');
  return game.kind === 'other' ? t('game.other', { id: game.projectId }) : t(`game.${game.kind}`);
}

export function LogGameBadge({ game }: { game: Game | null }) {
  const kind = game?.kind;
  const hasLogo = kind === 'retail' || kind === 'forever' || kind === 'titan' || kind === 'pandaria';
  return (
    <span className={`log-chip log-game-badge log-game-${kind ?? 'unknown'}`}>
      {hasLogo && <span className="log-game-logo" aria-hidden="true">W</span>}
      {gameName(game)}
    </span>
  );
}

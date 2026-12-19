import type { DataGame, LogView } from './api/types';

let dataGame: DataGame | null = null;
let spellNameGame: DataGame | null = null;
const listeners = new Set<() => void>();

/** The game data of the open log, which decides which spell icons show; the store keeps it in step. */
export function currentDataGame(): DataGame {
  return dataGame ?? 'retail';
}

/** Listeners hear only of other game data, not of every refresh of the open log. */
type GameIdentity = Pick<LogView, 'dataGame'> & Partial<Pick<LogView, 'game'>>;

/** A retail data fallback for icons does not imply a matching spell-name catalogue. */
export function spellNameGameOf(log: GameIdentity | null): DataGame | null {
  const game = log?.game?.kind;
  if (game === 'forever' || game === 'retail' || game === 'titan' || game === 'pandaria') return game;
  return game === undefined ? log?.dataGame ?? null : null;
}

export function currentSpellNameGame(): DataGame | null {
  return spellNameGame;
}

export function setCurrentLog(next: GameIdentity | null) {
  const changed = (next?.dataGame ?? null) !== dataGame;
  dataGame = next?.dataGame ?? null;
  spellNameGame = spellNameGameOf(next);
  if (changed) listeners.forEach((listener) => listener());
}

export function subscribeCurrentGame(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

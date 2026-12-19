import { IS_WEBSITE } from './build';
import { iconPath } from './imagePaths';

/** The website serves the game images itself (`npm run images`), so it sends no request to a third party. */
export const IMAGE_BASE = IS_WEBSITE ? `${import.meta.env.BASE_URL}images/` : 'https://wow.zamimg.com/images/wow/';

/** The URL of a path from `imagePaths.ts`. */
export const imageUrl = (path: string): string => `${IMAGE_BASE}${path.split('/').map(encodeURIComponent).join('/')}`;

const BLIZZARD_ICONS = 'https://render.worldofwarcraft.com/us/icons/56/';
const GAME_DATA = `${import.meta.env.BASE_URL}game-data/`;

export function onlineIconUrl(name: string): string {
  return IS_WEBSITE ? imageUrl(iconPath(name)) : BLIZZARD_ICONS + encodeURIComponent(name) + '.jpg';
}

/** Only retry known icon paths. Maps, portraits and self-hosted web builds never switch hosts. */
export function nextIconUrl(src: string): string | null {
  if (IS_WEBSITE) return null;
  if (src.startsWith(GAME_DATA)) {
    const match = /^(?:forever\/)?(?:spell-icons|icons)\/([a-z0-9_-]{1,128})\.(?:png|webp)$/.exec(src.slice(GAME_DATA.length));
    if (match) return onlineIconUrl(match[1]);
  }
  if (src.startsWith(BLIZZARD_ICONS)) {
    const match = /^([a-z0-9_-]{1,128})\.jpg$/.exec(src.slice(BLIZZARD_ICONS.length));
    if (match) return imageUrl(iconPath(match[1]));
  }
  return null;
}

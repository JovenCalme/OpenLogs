import { useState } from 'react';
import { type IconRef, useIconSrc } from '../icons';
import { nextIconUrl } from '../imageBase';
import { initials } from '../monogram';

const ICON_SIZE = 22;
const SMALL_ICON_SIZE = 18;

const hasStockSize = (size: number) => size === ICON_SIZE || size === SMALL_ICON_SIZE;
const tileClass = (size: number) => (size <= SMALL_ICON_SIZE ? 'ph-ico-s' : 'ph-ico');

interface Props {
  icon: IconRef;
  fallbackIcon?: IconRef;
  /** Edge in px; sizes other than the stylesheet's 22 and 18 are set inline. */
  size?: number;
  /** Accessible name; omit for decorative icons. */
  label?: string;
  /** What the icon shows (spell, player, item): its initials fill the tile when the image is missing. */
  name: string;
  /** The detail pages' header icon. */
  large?: boolean;
  /** CSS colour of the icon's 1px ring (the player header's class-tinted ring). */
  ring?: string;
}

/**
 * A framed game icon. A missing image (an unknown spell, game data not loaded yet, offline)
 * becomes a monogram tile.
 */
export function GameIcon({ icon, fallbackIcon, size = ICON_SIZE, label, name, large = false, ring }: Props) {
  const original = useIconSrc(icon);
  const [retry, setRetry] = useState<{ original: string; src: string | null } | null>(null);
  const src = retry?.original === original ? retry.src : original;
  const ringStyle = ring ? { boxShadow: `0 0 0 1px ${ring}` } : undefined;
  if (original === null || src === null) {
    if (fallbackIcon && fallbackIcon !== icon) return <GameIcon icon={fallbackIcon} name={name} label={label} size={size} large={large} ring={ring} />;
    if (!large) return <MonogramTile name={name} size={size} label={label} />;
    return (
      <span
        className="ph-ico ph-ico-lg"
        style={ringStyle}
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
      >
        {initials(name)}
      </span>
    );
  }
  return (
    <img
      className={large ? 'ico ico-lg' : size <= SMALL_ICON_SIZE ? 'ico-s' : 'ico'}
      src={src}
      alt={label ?? ''}
      style={large ? ringStyle : hasStockSize(size) ? undefined : { width: size, height: size }}
      onError={() => setRetry({ original, src: nextIconUrl(src) })}
    />
  );
}

/** A tile with the initials of `name`, e.g. for a missing icon. */
export function MonogramTile({ name, size = ICON_SIZE, label }: { name: string; size?: number; label?: string }) {
  const style = hasStockSize(size) ? undefined : { width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.4)) };
  return (
    <span
      className={tileClass(size)}
      style={style}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {initials(name)}
    </span>
  );
}

/** The "…" tile of a row without an icon of its own: unmatched support, the rest of a list. */
export function DotsTile({ size = ICON_SIZE }: { size?: 22 | 18 }) {
  return (
    <span className={tileClass(size)} aria-hidden="true">
      …
    </span>
  );
}

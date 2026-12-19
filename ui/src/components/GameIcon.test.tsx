import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GameIcon } from './GameIcon';

describe('GameIcon', () => {
  it('retries a missing local icon on Blizzard and Wowhead once each, then stops', () => {
    const { container, rerender } = render(<GameIcon icon="/game-data/forever/icons/inv_sword_04.webp" name="Sword" />);
    const icon = () => container.querySelector('img')!;
    fireEvent.error(icon());
    expect(icon()).toHaveAttribute('src', 'https://render.worldofwarcraft.com/us/icons/56/inv_sword_04.jpg');
    fireEvent.error(icon());
    expect(icon()).toHaveAttribute('src', 'https://wow.zamimg.com/images/wow/icons/large/inv_sword_04.jpg');
    fireEvent.error(icon());
    expect(icon()).toBeNull();
    rerender(<GameIcon icon="/game-data/forever/spell-icons/ability_parry.png" name="Parry" />);
    expect(icon()).toHaveAttribute('src', '/game-data/forever/spell-icons/ability_parry.png');
    fireEvent.error(icon());
    expect(icon()).toHaveAttribute('src', 'https://render.worldofwarcraft.com/us/icons/56/ability_parry.jpg');
  });

  it('falls back to the monogram when the image is missing and retries a new icon', () => {
    const { container, rerender } = render(<GameIcon icon="icon/missing" name="Time Warp" label="Time Warp at 0:02" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Time Warp at 0:02' })).toHaveTextContent('TW');
    rerender(<GameIcon icon="icon/ability_mage_timewarp" name="Time Warp" label="Time Warp at 0:02" />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'icon/ability_mage_timewarp');
  });
});

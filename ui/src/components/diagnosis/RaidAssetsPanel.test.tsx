import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { foreverSpellImage } from '../../foreverRaidAssets';
import { overviewFixture } from '../../test/overviewFixture';
import { RaidAssetsPanel } from './RaidAssetsPanel';

it('shows spells for the selected boss, cast range, and spells observed in the log', async () => {
  render(<RaidAssetsPanel game="forever" raid="barrowDeeps" encounters={[{ encounterId: 3486 }]} overview={overviewFixture} />);
  await userEvent.click(screen.getByText('3D scene and spell reference'));

  expect(screen.getByText('Chain Lightning')).toBeVisible();
  expect(screen.getByText('Cast range · 60 yd')).toBeVisible();
  expect(screen.getByText('Virulent Spit')).toBeVisible();
  expect(screen.queryByText('Phase Explosion')).not.toBeInTheDocument();
  expect(foreverSpellImage(1302131)).toBe('/forever-assets/spells/1302131.webp');
});

it.each(['barrowDeeps', 'hyjalSummit'] as const)('opens the %s replay from the reference panel', async (raid) => {
  const onOpenScene = vi.fn();
  render(<RaidAssetsPanel game="forever" raid={raid} encounters={[]} overview={overviewFixture} onOpenScene={onOpenScene} />);
  await userEvent.click(screen.getByText('3D scene and spell reference'));
  await userEvent.click(screen.getByRole('button', { name: 'Open 3D replay' }));
  expect(onOpenScene).toHaveBeenCalledOnce();
  expect(screen.queryByRole('region', { name: 'Instance maps' })).toBeNull();
});

it('keeps the interior and outdoor reference maps for Onyxia', async () => {
  render(<RaidAssetsPanel game="forever" raid="onyxiasLair" encounters={[]} overview={overviewFixture} />);
  await userEvent.click(screen.getByText('Maps and spell reference'));
  expect(screen.getByRole('img', { name: 'Inside Onyxia’s Lair' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dustwallow Marsh outdoor map' })).toBeVisible();
});

it('lists Retail boss skills logged without a cast marker', async () => {
  const overview = { ...overviewFixture, bossSpellIds: [1261010] };
  render(<RaidAssetsPanel game="retail" encounters={[{ encounterId: 3470 }]} overview={overview} />);
  await userEvent.click(screen.getByText('Combat spells', { selector: 'summary' }));
  expect(screen.getByText('#1261010')).toBeVisible();
  expect(screen.queryByLabelText('Instance maps')).toBeNull();
});

it('uses the observed sources even when no boss HP data identified a boss', async () => {
  const overview = {
    ...overviewFixture,
    encounterSpellSources: [{ encounterId: 42999, npcId: 72920, name: 'Stone Keeper', spellIds: [2839182] }],
    spells: { ...overviewFixture.spells, 2839182: { name: 'Stone Burst' } },
  };
  render(<RaidAssetsPanel game="retail" encounters={[{ encounterId: 42999 }]} overview={overview} />);
  await userEvent.click(screen.getByText('Combat spells', { selector: 'summary' }));
  const skill = screen.getByRole('button', { name: 'Stone Burst' });
  expect(skill).toBeVisible();
  const row = within(skill.closest('li')!);
  expect(row.getByText('Recorded sources · Stone Keeper')).toBeVisible();
  expect(row.getByText('In this log')).toBeVisible();
});

it('looks up equivalent numeric encounters only in the active realm and difficulty', async () => {
  const props = { overview: overviewFixture, encounters: [{ encounterId: 2725, difficulty: 19 }] };
  const { rerender } = render(<RaidAssetsPanel {...props} game="retail" />);
  await userEvent.click(screen.getByText('Combat spells', { selector: 'summary' }));
  expect(screen.getByText('#414843')).toBeVisible();
  rerender(<RaidAssetsPanel {...props} game="forever" />);
  expect(screen.queryByText('#414843')).toBeNull();
  rerender(<RaidAssetsPanel {...props} encounters={[{ encounterId: 2725, difficulty: 1 }]} game="retail" />);
  expect(screen.queryByText('#414843')).toBeNull();
});

it('shows independently observed Forever boss sources when this pull did not record their casts', async () => {
  render(<RaidAssetsPanel game="forever" raid="barrowDeeps" encounters={[{ encounterId: 3491, difficulty: 256 }]} overview={overviewFixture} />);
  await userEvent.click(screen.getByText('3D scene and spell reference'));
  const row = within(screen.getByText('#1302623').closest('li')!);
  expect(row.getByText('Seen in other logs')).toBeVisible();
  expect(row.getByText('Recorded sources · Boss · Chillhowl')).toBeVisible();
});

it.each([
  { raid: 'barrowDeeps', encounterId: 3483, otherEncounterId: 3484, spellId: 1293537, name: 'Power Overwhelming', boss: null },
  { raid: 'hyjalSummit', encounterId: 3344, otherEncounterId: 3345, spellId: 1258974, name: 'Putrefaction', boss: 'Ancient of Decay' },
  { raid: 'hyjalSummit', encounterId: 3348, otherEncounterId: 3345, spellId: 1271000, name: 'Crushing Brambles', boss: 'Nythus the Dreambound' },
  { raid: 'hyjalSummit', encounterId: 3348, otherEncounterId: 3345, spellId: 1270260, name: 'Rootbound Agony', boss: 'Nythus the Dreambound' },
] as const)('lists $name under the verified encounter with the available source evidence', async ({
  raid, encounterId, otherEncounterId, spellId, name, boss,
}) => {
  const props = { game: 'forever', raid, overview: overviewFixture } as const;
  const { rerender } = render(<RaidAssetsPanel {...props} encounters={[{ encounterId }]} />);
  await userEvent.click(screen.getByText('3D scene and spell reference'));
  const row = within(screen.getByText(`#${spellId}`).closest('li')!);
  expect(row.getByRole('button', { name })).toBeVisible();
  expect(row.getByText('Seen in other logs')).toBeVisible();
  if (boss) expect(row.getByText(`Recorded sources · Boss · ${boss}`)).toBeVisible();
  else expect(row.queryByText(/Recorded sources/)).toBeNull();

  rerender(<RaidAssetsPanel {...props} encounters={[{ encounterId: otherEncounterId }]} />);
  expect(screen.queryByText(`#${spellId}`)).toBeNull();
});

it('identifies an Onyxia encounter hazard by its observed environment source', async () => {
  render(<RaidAssetsPanel game="forever" raid="onyxiasLair" encounters={[{ encounterId: 1084 }]} overview={overviewFixture} />);
  await userEvent.click(screen.getByText('Maps and spell reference'));
  const hazard = within(screen.getByText('#1297431').closest('li')!);
  expect(hazard.getByText('Seen in other logs')).toBeVisible();
  expect(hazard.getByText('Recorded sources · Environment')).toBeVisible();
});

it('shows the observed Retail Voidscar Arena casts on Mythic Keystone difficulty', async () => {
  const props = { overview: overviewFixture, encounters: [{ encounterId: 3285, difficulty: 8 }] };
  const { rerender } = render(<RaidAssetsPanel {...props} game="retail" />);
  await userEvent.click(screen.getByText('Combat spells', { selector: 'summary' }));
  const spell = within(screen.getByText('#1296963').closest('li')!);
  expect(spell.getByText('Seen in other logs')).toBeVisible();
  expect(spell.getByText('Recorded sources · Boss · 塔兹拉尔')).toBeVisible();
  rerender(<RaidAssetsPanel {...props} game="forever" />);
  expect(screen.queryByText('#1296963')).toBeNull();
});

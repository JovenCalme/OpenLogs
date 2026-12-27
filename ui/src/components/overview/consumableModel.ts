import type { ConsumableKind, ContextEntry, QuickOverview } from '../../api/types';
import { currentSpellNameGame } from '../../currentGame';
import { chineseSpellText } from '../../spellLocalization';
import { locale, localizeChinese, t, type MessageKey } from '../../i18n/i18n';
import { spellName } from './players';

import forever from '../../../../crates/openlogs-gamedata/data/forever-consumables.json';
import retail from '../../../../crates/openlogs-gamedata/data/consumables.json';

function names(data: { consumables: { spell_id: number; name: string; name_zh: string; item_name_zh?: string }[] }) {
  return new Map(data.consumables.map(row => [row.spell_id, row]));
}
const itemNames = { forever: names(forever), retail: names(retail) };

export interface ConsumableColumn {
  kind: ConsumableKind;
  label: MessageKey;
  /** Shown only when someone used one. */
  onlyWhenUsed?: boolean;
}

const COLUMNS: ConsumableColumn[] = [
  { kind: 'combat_potion', label: 'consumables.combatPotion' },
  { kind: 'healthstone', label: 'consumables.healthstone' },
  { kind: 'health_potion', label: 'consumables.healthPotion' },
  // Not expected of every player, so never "missing"; shown only when someone drank one.
  { kind: 'mana_potion', label: 'consumables.manaPotion', onlyWhenUsed: true },
];

/** A use spell may have a generic name (e.g. Restore Mana) or identify several items. */
export function consumableName(kind: ConsumableKind, spellId: number, name: string): string {
  if (spellId > 0) {
    const game = currentSpellNameGame();
    const item = game === 'forever' || game === 'retail' ? itemNames[game].get(spellId) : undefined;
    if (locale === 'en-US') {
      if (item?.name === 'Restore Mana' && kind === 'mana_potion') return t('consumables.manaPotion');
      return item && chineseSpellText(name) ? item.name : name;
    }
    const label = item?.item_name_zh ?? item?.name_zh;
    if (label === '恢复法力' && kind === 'mana_potion') return t('consumables.manaPotion');
    if (label) return localizeChinese(label);
    if (chineseSpellText(name) && name !== t('overview.unknownSpell', { id: spellId })) return localizeChinese(name);
  }
  return t(COLUMNS.find(column => column.kind === kind)!.label);
}

// Zero means there is no observed spell. A different potion can start the
// shared cooldown without the player using this particular consumable.
export function contextSpellId(entry: ContextEntry): number | null {
  if (entry.item === 'defensive') return entry.spellId;
  if (!entry.spellId) return null;
  if (entry.state === 'used' || entry.state === 'on_cooldown') return entry.spellId;
  // Older Forever reports supplied retail representatives for unused items.
  return currentSpellNameGame() === 'forever' || locale !== 'en-US' ? null : entry.spellId;
}

export function consumableColumns(overview: QuickOverview): ConsumableColumn[] {
  return COLUMNS.filter((column) => !column.onlyWhenUsed || overview.consumables.some((u) => u.kind === column.kind));
}

export interface LegendItem {
  kind: ConsumableKind;
  spellId: number;
  name: string;
}

/**
 * The item legend: per shown column the item used most often (on a tie the first in
 * the backend's log order). Columns nobody used have no entry.
 */
export function consumableLegend(overview: QuickOverview, columns: ConsumableColumn[]): LegendItem[] {
  return columns.flatMap((column) => {
    const uses = overview.consumables.filter((u) => u.kind === column.kind);
    if (uses.length === 0) return [];
    const counts = new Map<number, number>();
    for (const use of uses) counts.set(use.spellId, (counts.get(use.spellId) ?? 0) + 1);
    let best = uses[0].spellId;
    for (const [spellId, n] of counts) if (n > (counts.get(best) ?? 0)) best = spellId;
    return [{ kind: column.kind, spellId: best, name: consumableName(column.kind, best, spellName(overview, best)) }];
  });
}

/** The roster split into two columns; the first gets the extra player (23 → 12 + 11). */
export function rosterHalves<T>(roster: T[]): [T[], T[]] {
  const cut = Math.ceil(roster.length / 2);
  return [roster.slice(0, cut), roster.slice(cut)];
}

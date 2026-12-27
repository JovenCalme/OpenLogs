import { useLocalItem } from './overview/localItem';
import { useItemTooltip, type ItemContext } from './overview/itemTooltip';
import type { DataGame, GearItem } from '../api/types';
import type { EnchantInfo, ItemInfo } from '../gameData';
import { localizeChinese, t } from '../i18n/i18n';
import { formatInteger } from '../i18n/format';
import { namedIcon } from '../icons';
import { GameIcon } from './GameIcon';
import { spellDescription, useSpellDetails } from './auras/auraSpellDescriptions';
import talentSpellIds from './auras/talentSpellIds.json';
import { type Table, enchantLines, itemName, qualityColor } from './player/overview/gearModel';

export { AuraTip as HoverCard } from './auras/AuraTip';

export function HoverDescription({ game, entryId }: { game: DataGame; entryId: number }) {
  const index: Readonly<Record<number, number>> | undefined = game === 'retail' || game === 'forever' ? talentSpellIds[game] : undefined;
  const spellId = index?.[entryId];
  const details = useSpellDetails(spellId ?? 0, game, 'talent');
  const description = spellDescription(details);
  const facts = details.online?.facts;
  return (
    <>
      {index && <p className="hud-aura-tip-description">{description || t(details.pending ? 'auras.spellLoading' : 'raidAssets.noDescription')}</p>}
      {description?.includes('…') && <span className="hud-aura-tip-kind">{t('auras.spellAmountContext')}</span>}
      {facts && facts.length > 0 && (
        <div className="hud-aura-tip-facts">
          {facts.map(fact => <span key={fact}>{fact}</span>)}
        </div>
      )}
      {spellId && <span className="hud-aura-tip-kind">{t('auras.spellId', { id: spellId })}</span>}
    </>
  );
}

interface ItemProps {
  setup?: ItemContext;
  game: DataGame;
  item: GearItem;
  items: Table<ItemInfo>;
  enchants: Table<EnchantInfo>;
}

export function ItemCard(props: ItemProps) {
  const { game, item, items, enchants, setup } = props;
  const info = items?.get(item.itemId);
  const name = itemName(items, item.itemId);
  const { lines, pending } = useItemTooltip(game, item, setup);
  const local = useLocalItem(!pending && !lines ? game : null, item, setup);
  const rows = lines ?? local.rows;
  const quality = local.quality !== undefined && info ? { ...info, quality: local.quality } : info;
  const enchantInText = rows.some(line => line.enchant);
  const gemName = (index: number) => item.gems[index] && itemName(items, item.gems[index].itemId);
  return (
    <div className="item-tooltip">
      <div className="hud-aura-tip-head">
        {info?.icon && <GameIcon icon={namedIcon(info.icon)} name={name} size={34} />}
        <div>
          <div className="hud-aura-tip-name" style={{ color: qualityColor(quality) }}>{name}</div>
          <div className="item-line gold">{t('setupTable.itemLevel', { ilvl: formatInteger(item.itemLevel) })}</div>
        </div>
      </div>
      {rows.map((line, i) => (
        <div key={i} className={'item-line ' + (line.tone ?? '')}>
          <span>
            {line.gem !== undefined && gemName(line.gem) && <>{t('setup.gemLabel')} · {gemName(line.gem)}　</>}
            {line.enchant && !line.text.startsWith('附魔') && <>{t('setup.enchantLabel')} · </>}
            {localizeChinese(line.text)}
          </span>
          {line.right && <span>{localizeChinese(line.right)}</span>}
        </div>
      ))}
      {enchantLines(item, enchants).map(({ id, name, tier }, i) => (
        enchantInText && i === 0 && item.enchantIds[0] ? null :
        <div key={i} className="item-line green">{t('setup.enchantLabel')} · {local.enchants?.[id] || name || id} {tier !== null && t('setup.enchantTier', { tier })}</div>
      ))}
      {item.gems.map((gem, i) => rows.some(row => row.gem === i) ? null : (
        <div key={i} className="item-line socket">{t('setup.gemLabel')} · {itemName(items, gem.itemId)} {local.gems?.[gem.itemId]}</div>
      ))}
      {local.rows.some(row => row.text.includes('…')) && <div className="item-line muted">{t('auras.spellAmountContext')}</div>}
      <div className="item-line item-source">
        <span>ID {item.itemId}</span>
        <span>{lines ? 'Wowhead' : pending ? t('setup.loadingItem') : local.rows.length ? t('setup.localData') : ''}</span>
      </div>
    </div>
  );
}

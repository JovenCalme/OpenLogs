mod support;

use openlogs_analysis::{
    ActorId, Attribution, ContextItem, ContextState, DeathContext, EventKind, Fight, NOBODY,
    ReportFilter, consumable_uses, cooldown_uses, death_context, death_recaps, deaths,
    defensive_uses,
};
use openlogs_gamedata::{ConsumableKind, Curated};
use openlogs_index::GameFlavor;
use support::{FightBuilder, HOSTILE_FLAGS, MELEE};

fn cast(b: &mut FightBuilder, t: i32, source: u32, spell_id: u32, name: &str) {
    let spell = b.spell(spell_id, name);
    b.push(t, source, NOBODY, spell, EventKind::CastSuccess);
}

fn die(b: &mut FightBuilder, t: i32, player: ActorId) {
    b.push(
        t,
        NOBODY,
        player,
        MELEE,
        EventKind::Died { unconscious: false },
    );
}

/// The context of every death of the fight, in death order.
fn contexts(fight: &Fight, curated: &Curated) -> Vec<Vec<DeathContext>> {
    let consumables = consumable_uses(fight, curated);
    let defensives = defensive_uses(fight, curated);
    deaths(fight)
        .iter()
        .map(|death| death_context(fight, curated, death, &consumables, &defensives))
        .collect()
}

#[test]
fn forever_consumables_require_the_correct_client_and_log_signal() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let mage = b.player("Player-1", "Raider", 62);
    cast(&mut b, 1_000, mage, 17534, "Healing Potion");
    cast(&mut b, 1_000, mage, 17534, "Healing Potion");
    b.push(
        1_001,
        mage,
        mage,
        17534,
        EventKind::Heal(support::heal(1200, 0)),
    );
    b.push(
        1_002,
        mage,
        mage,
        11732,
        EventKind::Heal(support::heal(900, 0)),
    );
    cast(&mut b, 2_000, mage, 1244431, "Healing Potion");
    cast(&mut b, 3_000, mage, 1234768, "Silvermoon Health Potion");
    let mut fight = b.build();
    let uses = consumable_uses(&fight, &curated);
    assert_eq!(
        uses.iter()
            .map(|u| (u.t, u.spell, u.kind))
            .collect::<Vec<_>>(),
        [(1_000, 17534, ConsumableKind::HealthPotion)]
    );
    fight.flavor = Some(GameFlavor::Retail);
    assert!(
        !consumable_uses(&fight, &curated)
            .iter()
            .any(|u| u.spell == 17534)
    );
    assert!(
        consumable_uses(&fight, &curated)
            .iter()
            .any(|u| u.spell == 1234768)
    );
    fight.flavor = Some(GameFlavor::Titan);
    assert!(consumable_uses(&fight, &curated).is_empty());
}

#[test]
fn forever_shared_cooldown_comes_from_a_prior_use_of_any_potion_kind() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let mage = b.player("Player-1", "Raider", 62);
    cast(&mut b, 10_000, mage, 17531, "恢复法力");
    die(&mut b, 25_000, mage);
    cast(&mut b, 180_000, mage, 6615, "自由行动");
    cast(&mut b, 200_000, mage, 11732, "特效治疗石");
    let fight = b.build();
    let recaps = death_recaps(
        &fight,
        &curated,
        &ReportFilter::whole(Attribution::Augmented),
    );
    let context = &recaps[0].context;
    for item in [ContextItem::HealthPotion, ContextItem::CombatPotion] {
        assert!(context.contains(&DeathContext {
            item,
            state: ContextState::OnCooldown { used_at: 10_000 },
            spell: None,
        }));
    }
    assert!(!context.iter().any(|c| c.item == ContextItem::Healthstone));
}

#[test]
fn forever_expired_immolation_oil_does_not_mask_the_shared_combat_potion() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let player = b.player("Player-1", "Raider", 62);
    cast(&mut b, 1_000, player, 6613, "暴怒");
    cast(&mut b, 9_000, player, 11350, "献祭之油");
    die(&mut b, 35_000, player);
    let context = &contexts(&b.build(), &curated)[0];
    assert!(context.contains(&DeathContext {
        item: ContextItem::CombatPotion,
        state: ContextState::OnCooldown { used_at: 1_000 },
        spell: Some(6613),
    }));
}

#[test]
fn forever_uses_the_logged_items_cooldown_duration() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(600_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let mage = b.player("Player-1", "Raider", 62);
    cast(&mut b, -2_000, mage, 3680, "次级隐形术");
    die(&mut b, 180_000, mage);
    let context = &contexts(&b.build(), &curated)[0];
    assert!(context.contains(&DeathContext {
        item: ContextItem::HealthPotion,
        state: ContextState::OnCooldown { used_at: -2_000 },
        spell: None,
    }));
    assert!(context.contains(&DeathContext {
        item: ContextItem::CombatPotion,
        state: ContextState::OnCooldown { used_at: -2_000 },
        spell: Some(3680),
    }));
}

#[test]
fn repeated_casts_within_five_seconds_are_one_use() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    let druid = b.player("Player-1", "Pyrrin-Emberfall-EU", 105);
    for t in [10_000, 10_500, 11_000, 200_000] {
        cast(&mut b, t, druid, 740, "Tranquility");
    }
    let dh = b.player("Player-2", "Morvain-Emberfall-EU", 1480);
    cast(&mut b, 800, dh, 370965, "The Hunt");
    cast(&mut b, 1_400, dh, 1246167, "The Hunt");
    let uses = cooldown_uses(&b.build(), &curated);
    let times: Vec<_> = uses.iter().map(|u| (u.player, u.t)).collect();
    assert_eq!(times, [(dh, 800), (druid, 10_000), (druid, 200_000)]);
}

#[test]
fn death_context_reports_used_on_cooldown_and_available() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    let dk = b.player("Player-1", "Rothgar-Emberfall-EU", 251);
    let lock = b.player("Player-2", "Årvel-Emberfall-EU", 266);
    let boss = b.unit("Vehicle-0-1-1-1-257758-01", "Ula'tek", HOSTILE_FLAGS);
    cast(&mut b, -2_000, dk, 1236994, "Potion of Recklessness");
    cast(&mut b, 52_000, dk, 6262, "Healthstone");
    cast(&mut b, 0, dk, 48707, "Anti-Magic Shell");
    cast(&mut b, 30_000, lock, 104773, "Unending Resolve");
    b.push(
        60_000,
        boss,
        dk,
        9,
        EventKind::Damage(support::damage(openlogs_analysis::DamageVia::Spell, 10, 5)),
    );
    b.push(
        60_000,
        NOBODY,
        dk,
        MELEE,
        EventKind::Died { unconscious: false },
    );
    let fight = b.build();
    let death = &deaths(&fight)[0];
    let consumables = consumable_uses(&fight, &curated);
    let defensives = defensive_uses(&fight, &curated);
    let context = death_context(&fight, &curated, death, &consumables, &defensives);
    assert_eq!(
        context,
        [
            DeathContext {
                item: ContextItem::Healthstone,
                state: ContextState::Used { t: 52_000 },
                spell: Some(6262),
            },
            DeathContext {
                // The pre-pot does not block it: health potions run their own cooldown.
                item: ContextItem::HealthPotion,
                state: ContextState::Available,
                spell: None,
            },
            DeathContext {
                item: ContextItem::CombatPotion,
                state: ContextState::OnCooldown { used_at: -2_000 },
                spell: Some(1236994),
            },
            DeathContext {
                item: ContextItem::Defensive(48792),
                state: ContextState::Available,
                spell: None,
            },
            DeathContext {
                item: ContextItem::Defensive(48707),
                state: ContextState::Available,
                spell: None,
            },
        ],
        "AMS (60 s) used 60 s earlier is available again; IBF (120 s) cannot be \"never used\" 60 s in"
    );
}

#[test]
fn a_defensive_not_used_although_ready_again_is_never_used() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(478_610);
    let wendel = b.player("Player-1", "Wendel-Emberfall-EU", 71);
    let early = b.player("Player-2", "Eyrin-Emberfall-EU", 577);
    let edge = b.player("Player-3", "Kaeren-Emberfall-EU", 577);
    let morvain = b.player("Player-4", "Morvain-Emberfall-EU", 577);
    // A warlock in the raid: every death gets a healthstone entry.
    let _lock = b.player("Player-5", "Årvel-Emberfall-EU", 266);
    die(&mut b, 33_200, wendel);
    die(&mut b, 59_999, early);
    die(&mut b, 60_000, edge);
    die(&mut b, 172_400, morvain);
    // Only after Wendel's death (a resurrected player): it does not count for that death.
    cast(&mut b, 233_000, wendel, 118038, "Die by the Sword");
    let fight = b.build();
    let all = contexts(&fight, &curated);
    let states: Vec<Option<ContextState>> = all
        .iter()
        .map(|context| {
            context
                .iter()
                .find(|c| matches!(c.item, ContextItem::Defensive(118038 | 198589)))
                .map(|c| c.state)
        })
        .collect();
    assert_eq!(
        states,
        [
            // Die by the Sword (120 s) could not have come back 33 s in.
            Some(ContextState::Available),
            // Blur (60 s): one millisecond short of a whole cooldown.
            Some(ContextState::Available),
            Some(ContextState::NeverUsed),
            Some(ContextState::NeverUsed),
        ]
    );
    // Consumables are never "never used": Morvain's stone and potion are simply unused.
    assert!(
        all[3]
            .iter()
            .filter(|c| !matches!(c.item, ContextItem::Defensive(_)))
            .all(|c| c.state == ContextState::Available),
        "{:?}",
        all[3]
    );
}

#[test]
fn a_warlock_from_an_earlier_pull_does_not_count() {
    let curated = Curated::bundled();
    let mut earlier = FightBuilder::new(60_000);
    earlier.player("Player-2", "Årvel-Emberfall-EU", 266);

    let mut b = FightBuilder::new(60_000);
    b.fight.actors = earlier.fight.actors.carried_over();
    let dk = b.player("Player-1", "Rothgar-Emberfall-EU", 251);
    die(&mut b, 30_000, dk);
    let context = &contexts(&b.build(), &curated)[0];
    assert!(context.iter().all(|c| c.item != ContextItem::Healthstone));
}

#[test]
fn forever_major_cooldowns_use_the_log_catalogue_and_deduplicate_casts() {
    use openlogs_gamedata::CooldownCategory;

    let curated = Curated::bundled();
    let mut b = FightBuilder::new(300_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let druid = b.player("Player-1", "Druid", 1484);
    let mage = b.player("Player-2", "Mage", 62);
    cast(&mut b, 500, mage, 365350, "Arcane Surge");
    for t in [1_000, 1_400, 61_000] {
        cast(&mut b, t, druid, 22812, "树皮术");
    }
    let mut fight = b.build();
    let uses = cooldown_uses(&fight, &curated);
    assert_eq!(
        uses.iter().map(|u| u.t).collect::<Vec<_>>(),
        [1_000, 61_000]
    );
    assert!(
        uses.iter()
            .all(|u| u.category == CooldownCategory::PersonalDefensive)
    );
    fight.flavor = Some(GameFlavor::Retail);
    let retail = cooldown_uses(&fight, &curated);
    assert_eq!(retail.iter().map(|u| u.spell).collect::<Vec<_>>(), [365350]);
}

#[test]
fn titan_uses_its_own_cooldown_ids_without_retail_spec_ids() {
    use openlogs_gamedata::CooldownCategory::*;

    let curated = Curated::bundled();
    let mut b = FightBuilder::new(120_000);
    b.fight.flavor = Some(GameFlavor::Titan);
    let mage = b.player("Player-1", "Mage", 0);
    let dk = b.player("Player-2", "DeathKnight", 0);
    let shaman = b.player("Player-3", "Shaman", 0);
    let priest = b.player("Player-4", "Priest", 0);
    cast(&mut b, 100, mage, 365350, "Arcane Surge");
    cast(&mut b, 200, mage, 1310994, "迅捷审判");
    cast(&mut b, 500, mage, 12472, "冰冷血脉");
    cast(&mut b, 750, mage, 12472, "冰冷血脉");
    cast(&mut b, 1000, shaman, 32182, "英勇");
    cast(&mut b, 2000, dk, 48792, "冰封之韧");
    cast(&mut b, 4000, priest, 64843, "神圣赞美诗");
    let uses = cooldown_uses(&b.build(), &curated);
    assert_eq!(
        uses.iter()
            .map(|u| (u.spell, u.category))
            .collect::<Vec<_>>(),
        [
            (12472, Offensive),
            (32182, Bloodlust),
            (48792, PersonalDefensive),
            (64843, RaidDefensive)
        ]
    );
}

#[test]
fn pandaria_tracks_monk_cooldowns_and_time_warp_with_unknown_spec() {
    use openlogs_gamedata::CooldownCategory::*;

    let curated = Curated::bundled();
    let mut b = FightBuilder::new(180_000);
    b.fight.flavor = Some(GameFlavor::Pandaria);
    let monk = b.player("Player-1", "Monk", 0);
    let mage = b.player("Player-2", "Mage", 0);
    cast(&mut b, 100, mage, 365350, "Arcane Surge");
    cast(&mut b, 200, mage, 1309397, "月神轨道炮");
    cast(&mut b, 500, mage, 80353, "时间扭曲");
    cast(&mut b, 800, mage, 131078, "冰冷血脉");
    cast(&mut b, 1000, monk, 123904, "白虎下凡");
    cast(&mut b, 2000, monk, 122783, "散魔功");
    cast(&mut b, 2010, monk, 122783, "散魔功");
    let uses = cooldown_uses(&b.build(), &curated);
    assert_eq!(
        uses.iter()
            .map(|u| (u.spell, u.category))
            .collect::<Vec<_>>(),
        [
            (80353, Bloodlust),
            (131078, Offensive),
            (123904, Offensive),
            (122783, PersonalDefensive)
        ]
    );
}

#[test]
fn forever_dark_rune_counts_once_as_mana_but_shares_the_stone_cooldown() {
    let curated = Curated::bundled();
    let mut b = FightBuilder::new(180_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    let mage = b.player("Player-1", "Raider", 62);
    let other = b.player("Player-2", "Other", 62);
    cast(&mut b, 1_000, other, 11732, "特效治疗石");
    b.push(
        9_999,
        mage,
        mage,
        27869,
        EventKind::Energize(openlogs_analysis::Energize {
            power_type: 0,
            amount: 1000.0,
            over_energize: 0.0,
        }),
    );
    cast(&mut b, 10_000, mage, 27869, "黑暗符文");
    b.hit(10_001, mage, mage, 27869, 956, (3523, 5555));
    die(&mut b, 25_000, mage);
    let mut fight = b.build();
    let uses = consumable_uses(&fight, &curated);
    assert_eq!(uses.len(), 2);
    assert_eq!(
        (uses[1].kind, uses[1].spell, uses[1].t),
        (ConsumableKind::ManaPotion, 27869, 10_000)
    );
    let context = &contexts(&fight, &curated)[0];
    assert!(context.contains(&DeathContext {
        item: ContextItem::Healthstone,
        state: ContextState::OnCooldown { used_at: 10_000 },
        spell: None,
    }));
    assert!(!context.iter().any(|c| matches!(
        c.item,
        ContextItem::HealthPotion | ContextItem::CombatPotion
    ) && matches!(c.state, ContextState::OnCooldown { .. })));
    fight.flavor = Some(GameFlavor::Retail);
    assert!(
        !consumable_uses(&fight, &curated)
            .iter()
            .any(|u| u.spell == 27869)
    );
}

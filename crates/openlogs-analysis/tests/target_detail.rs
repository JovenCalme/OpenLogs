mod support;

use openlogs_analysis::{
    AbilityRef, Attribution, Damage, DamageVia, EventKind, NOBODY, Overkill, ReportFilter, Scope,
    UnitLife, UnitRef, Wave, enemy_groups, target_detail,
};
use support::{FightBuilder, HOSTILE_FLAGS, damage};

const AUG: Attribution = Attribution::Augmented;

fn whole(attribution: Attribution) -> ReportFilter {
    ReportFilter::whole(attribution)
}

fn died() -> EventKind {
    EventKind::Died { unconscious: false }
}

struct Scene {
    b: FightBuilder,
    mage: u32,
    warrior: u32,
    rawlings: [u32; 3],
}

fn scene() -> Scene {
    let mut b = FightBuilder::new(60_000);
    b.fight.name = "Ula'tek".to_string();
    let mage = b.player("Player-1", "Faelan-Emberfall-EU", 62);
    let warrior = b.player("Player-2", "Wendel-Emberfall-EU", 71);
    let boss = b.unit("Vehicle-0-1-1-1-257758-01", "Ula'tek", HOSTILE_FLAGS);
    let rawlings = [1, 2, 3].map(|i| {
        b.unit(
            &format!("Creature-0-1-1-1-261874-0{i}"),
            "Blightscale Rawling",
            HOSTILE_FLAGS,
        )
    });
    let rattle = b.unit("Creature-0-1-1-1-262000-01", "Gore Rattle", HOSTILE_FLAGS);
    b.spell(1, "Arcane Barrage");
    // Boss and Gore Rattle share a 1 M health pool; Rawlings have 50 k.
    b.hit(500, mage, boss, 1, 1_000, (900_000, 1_000_000));
    b.hit(600, mage, rattle, 1, 100, (900_000, 1_000_000));
    let [r1, r2, r3] = rawlings;
    b.hit(1_000, mage, r1, 1, 100, (40_000, 50_000));
    b.hit(7_000, warrior, r1, 1, 50, (0, 50_000));
    b.push(8_000, NOBODY, r1, 0, died());
    b.hit(3_000, mage, r2, 1, 100, (45_000, 50_000));
    b.hit(9_000, mage, r2, 1, 100, (40_000, 50_000));
    b.hit(20_000, warrior, r3, 1, 200, (0, 50_000));
    b.push(30_000, NOBODY, r3, 0, died());
    Scene {
        b,
        mage,
        warrior,
        rawlings,
    }
}

#[test]
fn enemy_groups_merge_units_by_name() {
    let mut s = scene();
    let groups = enemy_groups(&s.b.build(), &whole(AUG));
    let rows: Vec<_> = groups
        .iter()
        .map(|g| (g.name.as_str(), g.units, g.damage_taken, g.is_boss))
        .collect();
    assert_eq!(
        rows,
        [
            ("Ula'tek", 1, 1_000, true),
            ("Blightscale Rawling", 3, 550, false),
            ("Gore Rattle", 1, 100, false)
        ]
    );
}

#[test]
fn target_detail_lifetimes_waves_and_players() {
    let mut s = scene();
    let fight = s.b.build();
    let [r1, r2, r3] = s.rawlings;
    let detail = target_detail(
        &fight,
        "Blightscale Rawling",
        &whole(AUG),
        &Scope::default(),
    )
    .unwrap();
    assert_eq!(
        (detail.damage_taken, detail.raid_damage, detail.max_hp),
        (550, 1_650, Some(50_000))
    );
    assert_eq!(
        detail.units,
        [
            UnitLife {
                actor: r1,
                first_hit: 1_000,
                last_hit: 7_000,
                death: Some(8_000),
                first_focused_hit: None,
                focus_by_player: vec![],
            },
            UnitLife {
                actor: r2,
                first_hit: 3_000,
                last_hit: 9_000,
                death: None,
                first_focused_hit: None,
                focus_by_player: vec![],
            },
            UnitLife {
                actor: r3,
                first_hit: 20_000,
                last_hit: 20_000,
                death: Some(30_000),
                first_focused_hit: None,
                focus_by_player: vec![],
            },
        ]
    );
    assert_eq!(
        detail.waves,
        [
            Wave {
                start_ms: 1_000,
                units: 2,
                killed: 1,
                clear_ms: 8_000,
                avg_life_ms: Some(7_000)
            },
            Wave {
                start_ms: 20_000,
                units: 1,
                killed: 1,
                clear_ms: 10_000,
                avg_life_ms: Some(10_000)
            },
        ]
    );
    assert_eq!(detail.by_player, vec![(s.mage, 300), (s.warrior, 250)]);

    let late = ReportFilter {
        start_ms: 10_000,
        end_ms: 60_000,
        attribution: AUG,
        overkill: Overkill::Excluded,
    };
    let detail = target_detail(&fight, "Blightscale Rawling", &late, &Scope::default()).unwrap();
    assert_eq!(
        detail.units.iter().map(|u| u.actor).collect::<Vec<_>>(),
        [r3]
    );
    assert_eq!(detail.damage_taken, 200);
}

#[test]
fn focus_delay_uses_each_instances_first_eligible_hit_per_player() {
    let mut s = scene();
    let [r1, r2, _] = s.rawlings;
    let tagged = Damage {
        single_target: true,
        ..damage(DamageVia::Periodic, 100, 0)
    };
    let excluded = Damage {
        supporter: s.warrior,
        ..tagged
    };
    // The earlier untagged damage still contributes to totals, but cannot start the focus timer.
    s.b.push(1_100, s.mage, r1, 1, EventKind::Damage(excluded));
    s.b.push(1_500, s.mage, r1, 1, EventKind::Damage(tagged));
    s.b.push(4_500, s.mage, r1, 1, EventKind::Damage(tagged));
    s.b.push(
        2_400,
        s.warrior,
        r1,
        0,
        EventKind::Damage(damage(DamageVia::Swing, 200, 0)),
    );
    s.b.push(5_000, s.warrior, r2, 1, EventKind::Damage(tagged));
    let fight = s.b.build();
    let result = target_detail(
        &fight,
        "Blightscale Rawling",
        &whole(AUG),
        &Scope::default(),
    )
    .unwrap();
    assert_eq!(result.units[0].first_hit, 1_000);
    assert_eq!(result.units[0].first_focused_hit, Some(1_500));
    assert_eq!(
        result.units[0].focus_by_player,
        [(s.mage, 1_500), (s.warrior, 2_400)]
    );
    assert_eq!(result.units[1].first_focused_hit, Some(5_000));
    assert_eq!(result.units[1].focus_by_player, [(s.warrior, 5_000)]);
    assert_eq!(result.units[2].first_focused_hit, None);
}

#[test]
fn bosses_count_as_killed_on_a_kill() {
    let mut s = scene();
    s.b.fight.outcome = openlogs_index::Outcome::Kill;
    let fight = s.b.build();
    // The boss's UNIT_DIED is logged just after ENCOUNTER_END, outside the fight slice.
    let boss = target_detail(&fight, "Ula'tek", &whole(AUG), &Scope::default()).unwrap();
    assert_eq!(boss.units[0].death, Some(60_000));
    let rattle = target_detail(&fight, "Gore Rattle", &whole(AUG), &Scope::default()).unwrap();
    assert_eq!(
        rattle.units[0].death, None,
        "only boss units die with the encounter"
    );
}

#[test]
fn source_and_ability_selections_narrow_the_damage_on_the_enemy() {
    let mut s = scene();
    s.b.spell(2, "Execute");
    let [r1, ..] = s.rawlings;
    s.b.hit(7_500, s.warrior, r1, 2, 25, (0, 50_000));
    let fight = s.b.build();
    let warrior = Scope {
        source: vec![UnitRef::Player(s.warrior)],
        ..Scope::default()
    };
    let detail = target_detail(&fight, "Blightscale Rawling", &whole(AUG), &warrior).unwrap();
    assert_eq!((detail.damage_taken, detail.raid_damage), (275, 275));
    assert!(
        detail.by_player.is_empty(),
        "one source needs no by-player block"
    );
    assert_eq!(detail.units.len(), 3, "the lifetimes stay whole");

    let execute = Scope {
        ability: vec![AbilityRef::Name("Execute".into())],
        ..Scope::default()
    };
    let detail = target_detail(&fight, "Blightscale Rawling", &whole(AUG), &execute).unwrap();
    assert_eq!(detail.by_player, [(s.warrior, 25)]);
}

#[test]
fn reattributed_support_moves_from_the_buffed_player_to_the_evoker() {
    let mut s = scene();
    let evoker = s.b.player("Player-3", "Speronis-Stonevale-EU", 1473);
    s.b.spell(395152, "Ebon Might");
    let [r1, ..] = s.rawlings;
    let aug = EventKind::Damage(Damage {
        supporter: evoker,
        ..damage(DamageVia::Spell, 100, 0)
    });
    s.b.hit(7_500, s.warrior, r1, 1, 1_000, (0, 50_000));
    s.b.push(7_500, s.warrior, r1, 395152, aug);
    let fight = s.b.build();
    let by_player = |attribution| {
        target_detail(
            &fight,
            "Blightscale Rawling",
            &whole(attribution),
            &Scope::default(),
        )
        .unwrap()
        .by_player
    };
    assert_eq!(by_player(AUG), [(s.warrior, 1_250), (s.mage, 300)]);
    assert_eq!(
        by_player(Attribution::Reattributed),
        [(s.warrior, 1_150), (s.mage, 300), (evoker, 100)]
    );
}

#[test]
fn delayed_first_hits_do_not_split_a_single_forever_bramble_wave() {
    let mut b = FightBuilder::new(60_000);
    b.fight.encounter_id = 3348;
    b.fight.flavor = Some(openlogs_index::GameFlavor::Forever);
    let mage = b.player("Player-1", "Mage", 62);
    for (i, spawn, hit) in [(1, 1000, 1200), (2, 1001, 7900), (3, 31000, 31200)] {
        let unit = b.unit(
            &format!("Creature-0-1-1-1-257210-0{i}"),
            "Brambles",
            HOSTILE_FLAGS,
        );
        b.push(spawn, unit, mage, 1334278, EventKind::CastSuccess);
        b.hit(hit, mage, unit, 1, 100, (100, 200));
    }
    let d = target_detail(&b.build(), "Brambles", &whole(AUG), &Scope::default()).unwrap();
    assert_eq!(
        d.waves
            .iter()
            .map(|w| (w.start_ms, w.units))
            .collect::<Vec<_>>(),
        [(1200, 2), (31200, 1)]
    );
}

#[test]
fn council_members_remain_bosses_even_with_low_damage() {
    let mut b = FightBuilder::new(60_000);
    b.fight.encounter_id = 3347;
    b.fight.flavor = Some(openlogs_index::GameFlavor::Forever);
    let mage = b.player("Player-1", "Mage", 62);
    for (id, amount) in [
        (250082, 10),
        (250083, 100),
        (250084, 1000),
        (250085, 20),
        (275929, 300),
    ] {
        let unit = b.unit(
            &format!("Creature-0-1-1-1-{id}-01"),
            &id.to_string(),
            HOSTILE_FLAGS,
        );
        b.hit(1000, mage, unit, 1, amount, (100, 2000));
    }
    let groups = enemy_groups(&b.build(), &whole(AUG));
    assert_eq!(groups.len(), 5);
    assert!(groups.iter().all(|g| g.is_boss == (g.name != "275929")));
}

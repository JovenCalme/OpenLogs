mod support;

use openlogs_analysis::{EventKind, NOBODY, configured_phases, quick_overview};
use openlogs_gamedata::{Curated, PhaseConfig, PhaseRule, PhaseTrigger};
use support::{FightBuilder, HOSTILE_FLAGS};

fn config(rules: Vec<(&str, PhaseTrigger)>) -> PhaseConfig {
    PhaseConfig {
        version: 1,
        encounter_id: 3492,
        phases: rules
            .into_iter()
            .map(|(name, start)| PhaseRule {
                name: name.to_string(),
                start,
            })
            .collect(),
    }
}

struct Scene {
    b: FightBuilder,
    hp: Vec<Option<f32>>,
}

fn scene() -> Scene {
    let mut b = FightBuilder::new(60_000);
    let mage = b.player("Player-1", "Faelan-Emberfall-EU", 62);
    let boss = b.unit("Vehicle-0-1-1-1-257758-01", "Ula'tek", HOSTILE_FLAGS);
    let add = b.unit(
        "Creature-0-1-1-1-261874-01",
        "Blightscale Rawling",
        HOSTILE_FLAGS,
    );
    b.hit(10_000, mage, add, 1, 100, (900, 1_000));
    b.push(30_000, boss, NOBODY, 5, EventKind::CastStart);
    let mut hp = vec![Some(100.0); 60];
    for v in hp.iter_mut().skip(40) {
        *v = Some(25.0);
    }
    Scene { b, hp }
}

#[test]
fn triggers_name_phases_in_order() {
    let mut s = scene();
    let fight = s.b.build();
    let rules = config(vec![
        ("P1", PhaseTrigger::Pull),
        (
            "Adds",
            PhaseTrigger::UnitAppears {
                name: "Blightscale Rawling".into(),
            },
        ),
        ("Burn", PhaseTrigger::BossHpBelow { percent: 30 }),
        ("Spit", PhaseTrigger::Cast { spell_id: 5 }),
    ]);
    let phases: Vec<_> = configured_phases(&fight, &rules, &s.hp, 1_000)
        .into_iter()
        .map(|p| (p.name.unwrap(), p.number, p.start_ms, p.end_ms))
        .collect();
    // The Spit cast at 30 s comes before Burn started (40 s), so it is not searched for.
    assert_eq!(
        phases,
        [
            ("P1".to_string(), 1, 0, 10_000),
            ("Adds".to_string(), 2, 10_000, 40_000),
            ("Burn".to_string(), 3, 40_000, 60_000)
        ]
    );
}

#[test]
fn aborted_pulls_ignore_phase_configs() {
    let mut b = FightBuilder::new(4_000);
    let mage = b.player("Player-1", "Faelan-Emberfall-EU", 62);
    let add = b.unit(
        "Creature-0-1-1-1-261874-01",
        "Blightscale Rawling",
        HOSTILE_FLAGS,
    );
    b.hit(1_000, mage, add, 1, 100, (900, 1_000));
    let fight = b.build();
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir(dir.path().join("phases")).unwrap();
    std::fs::write(
        dir.path().join("phases/3492.json"),
        r#"{ "version": 1, "encounter_id": 3492, "phases": [
            { "name": "P1", "start": { "type": "pull" } },
            { "name": "Adds", "start": { "type": "unit_appears", "name": "Blightscale Rawling" } } ] }"#,
    )
    .unwrap();
    let overview = quick_overview(&fight, &Curated::load(Some(dir.path())));
    assert!(overview.timeline.phases.is_empty());
}

#[test]
fn forever_add_windows_follow_the_boss_and_repeat_without_duplicate_casts() {
    use openlogs_analysis::{AuraAction, AuraType};
    use openlogs_index::GameFlavor;
    let mut b = FightBuilder::new(100_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    b.fight.encounter_id = 3346;
    let boss = b.unit("Creature-0-1-1-1-250077-01", "Kathris", HOSTILE_FLAGS);
    let aura = |action| EventKind::Aura {
        action,
        aura_type: AuraType::Buff,
        stacks: None,
        broken_by: 0,
    };
    b.push(10_000, boss, boss, 1270498, EventKind::CastStart);
    b.push(13_000, boss, boss, 1270498, aura(AuraAction::Applied));
    b.push(13_001, boss, boss, 1270498, EventKind::CastSuccess);
    b.push(43_000, boss, boss, 1270498, aura(AuraAction::Removed));
    b.push(63_000, boss, boss, 1270498, aura(AuraAction::Applied));
    let mut f = b.build();
    let phases = |f: &openlogs_analysis::Fight| {
        quick_overview(f, &Curated::bundled())
            .timeline
            .phases
            .into_iter()
            .map(|p| (p.start_ms, p.end_ms, p.name))
            .collect::<Vec<_>>()
    };
    assert_eq!(
        phases(&f),
        [
            (0, 13000, "P1"),
            (13000, 43000, "P2"),
            (43000, 63000, "P1"),
            (63000, 100000, "P2")
        ]
        .map(|(a, b, n)| (a, b, Some(n.into())))
    );
    f.flavor = Some(GameFlavor::Retail);
    assert!(phases(&f).is_empty());
}

#[test]
fn nythus_dream_includes_the_waking_bramble_wave() {
    use openlogs_analysis::{AuraAction, AuraType};
    use openlogs_index::GameFlavor;
    let mut b = FightBuilder::new(120_000);
    b.fight.flavor = Some(GameFlavor::Forever);
    b.fight.encounter_id = 3348;
    let boss = b.unit("Creature-0-1-1-1-250078-01", "Nythus", HOSTILE_FLAGS);
    for (t, spell, action) in [
        (53000, 1270643, AuraAction::Applied),
        (83000, 1270643, AuraAction::Removed),
        (83000, 1270648, AuraAction::Applied),
        (93000, 1270648, AuraAction::Removed),
    ] {
        b.push(
            t,
            boss,
            boss,
            spell,
            EventKind::Aura {
                action,
                aura_type: AuraType::Buff,
                stacks: None,
                broken_by: 0,
            },
        );
    }
    let p = quick_overview(&b.build(), &Curated::bundled())
        .timeline
        .phases;
    assert_eq!(
        p.iter().map(|p| p.start_ms).collect::<Vec<_>>(),
        [0, 53000, 93000]
    );
}

#[test]
fn umbrinoth_uses_one_boundary_per_portal_even_when_the_last_wave_casts_together() {
    let mut b = FightBuilder::new(500_000);
    b.fight.flavor = Some(openlogs_index::GameFlavor::Forever);
    b.fight.encounter_id = 3488;
    let boss = b.unit("Creature-0-1-1-1-259913-01", "Umbrinoth", HOSTILE_FLAGS);
    for (t, spell) in [
        (87000, 1295984),
        (87001, 1295984),
        (190000, 1296468),
        (296000, 1296469),
        (395000, 1295981),
        (395000, 1301741),
        (395001, 1304892),
        (395002, 1304890),
    ] {
        b.push(t, boss, boss, spell, EventKind::CastSuccess);
    }
    let p = quick_overview(&b.build(), &Curated::bundled())
        .timeline
        .phases;
    assert_eq!(
        p.iter().map(|p| p.start_ms).collect::<Vec<_>>(),
        [0, 87000, 190000, 296000, 395000]
    );
}

#[test]
fn onyxia_does_not_reenter_air_phase_on_a_higher_hp_sample() {
    let mut b = FightBuilder::new(100_000);
    b.fight.flavor = Some(openlogs_index::GameFlavor::Forever);
    b.fight.encounter_id = 1084;
    let mage = b.player("Player-1", "Mage", 62);
    let boss = b.unit("Creature-0-1-1-1-10184-01", "Onyxia", HOSTILE_FLAGS);
    for (t, hp) in [
        (1000, 99),
        (20000, 65),
        (30000, 68),
        (50000, 40),
        (60000, 43),
    ] {
        b.hit(t, mage, boss, 1, 100, (hp, 100));
    }
    let p = quick_overview(&b.build(), &Curated::bundled())
        .timeline
        .phases;
    assert_eq!(
        p.iter().map(|p| p.start_ms).collect::<Vec<_>>(),
        [0, 20000, 50000]
    );
}

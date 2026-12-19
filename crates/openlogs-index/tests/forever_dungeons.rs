mod common;

use common::{RAVEL, Unit, boss_end, boss_start, hit, outside, pack, zone};
use openlogs_index::{BlackrockSpireWing, Outcome, RunKind, index_bytes};

const HEADER: &str = "11/17/2026 19:59:00.0000  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,0,BUILD_VERSION,1.60.1,PROJECT_ID,18\n";
const BLACKROCK_TRASH: Unit = Unit {
    guid: "Creature-0-5250-229-550-9819-000016AAAA",
    name: "Blackhand Veteran",
    flags: "0xa48",
};
const SCHOLOMANCE_TRASH: Unit = Unit {
    guid: "Creature-0-5250-289-550-10485-000016AAAA",
    name: "Risen Aberration",
    flags: "0xa48",
};

#[test]
fn two_blackrock_wings_in_one_copy_are_distinct_runs_even_with_same_group_size() {
    let log = [
        HEADER.to_string(),
        zone("11/17/2026 20:00:00.0000", 229, "黑石塔", 1),
        pack(0, &BLACKROCK_TRASH),
        boss_start("11/17/2026 20:01:10.0000", 3062, "上层首领", 229),
        boss_end("11/17/2026 20:01:15.0000", 3062, "上层首领", true),
        zone("11/17/2026 20:01:18.0000", 229, "黑石塔", 1),
        boss_start("11/17/2026 20:01:20.0000", 270, "下层首领", 229),
        hit("11/17/2026 20:01:21.0000", &RAVEL, &BLACKROCK_TRASH, 100),
        boss_end("11/17/2026 20:01:25.0000", 270, "下层首领", false),
    ]
    .concat();
    let index = index_bytes(log.as_bytes());
    assert_eq!(index.broken_lines, 0);
    let runs: Vec<_> = index.fights.iter().filter(|fight| fight.is_run()).collect();
    assert_eq!(runs.len(), 2);
    let [upper, lower] = [runs[0], runs[1]];
    assert_eq!(
        upper.blackrock_spire_wing(),
        Some(BlackrockSpireWing::Upper)
    );
    assert_eq!(
        lower.blackrock_spire_wing(),
        Some(BlackrockSpireWing::Lower)
    );
    assert_eq!(upper.forever_dungeon_group_size(), Some(10));
    assert_eq!(lower.forever_dungeon_group_size(), Some(5));
    assert_eq!((upper.group_size, lower.group_size), (5, 5));
    assert!(upper.end_offset <= lower.prelude_offset);
    let bosses: Vec<_> = index
        .fights
        .iter()
        .filter(|fight| fight.encounter_id != 0)
        .collect();
    assert_eq!(bosses[0].run_index, Some(upper.index));
    assert_eq!(bosses[0].outcome, Outcome::Kill);
    assert_eq!(bosses[1].run_index, Some(lower.index));
    assert_eq!(bosses[1].outcome, Outcome::Wipe);
    assert_eq!(
        index
            .fights
            .iter()
            .find(|fight| fight.is_combat())
            .unwrap()
            .run_index,
        Some(upper.index)
    );
}

#[test]
fn explicit_blackrock_wing_without_a_boss_is_named_but_generic_zone_remains_unknown() {
    let log = [
        HEADER.to_string(),
        zone("11/17/2026 20:00:00.0000", 229, "黑石塔上层", 1),
        pack(0, &BLACKROCK_TRASH),
    ]
    .concat();
    let index = index_bytes(log.as_bytes());
    let run = index.fights.iter().find(|fight| fight.is_run()).unwrap();
    assert_eq!(run.blackrock_spire_wing(), Some(BlackrockSpireWing::Upper));
    let generic = log.replace("黑石塔上层", "黑石塔");
    let index = index_bytes(generic.as_bytes());
    let run = index.fights.iter().find(|fight| fight.is_run()).unwrap();
    assert_eq!(run.blackrock_spire_wing(), None);
    assert_eq!(run.forever_dungeon_group_size(), None);
}

#[test]
fn a_normal_forever_dungeon_can_start_before_its_first_boss_at_zone_difficulty_zero() {
    let log = [
        HEADER.to_string(),
        zone("11/17/2026 20:00:00.0000", 329, "斯坦索姆", 0),
        boss_start("11/17/2026 20:00:15.0000", 479, "斯坦索姆首领", 329),
        boss_end("11/17/2026 20:00:25.0000", 479, "斯坦索姆首领", true),
    ]
    .concat();
    let index = index_bytes(log.as_bytes());
    let [run, boss] = index.fights.as_slice() else {
        panic!("expected a run and a boss")
    };
    assert_eq!(run.run, Some(RunKind::Dungeon));
    assert_eq!(run.start_offset, HEADER.len() as u64);
    assert_eq!(
        (run.instance_id, run.difficulty, run.group_size),
        (329, 1, 5)
    );
    assert_eq!(boss.run_index, Some(run.index));
    assert_eq!(run.forever_dungeon_group_size(), Some(5));
}

#[test]
fn scholomance_rejoins_the_same_copy_and_listens_for_both_overlapping_encounters() {
    let log = [
        HEADER.to_string(),
        zone("11/17/2026 20:00:00.0000", 289, "通灵学院", 1),
        pack(0, &SCHOLOMANCE_TRASH),
        outside("11/17/2026 20:01:00.0000"),
        zone("11/17/2026 20:02:00.0000", 0, "通灵学院", 0),
        boss_start("11/17/2026 20:02:03.0000", 2813, "维克图斯", 289),
        boss_start("11/17/2026 20:02:03.0130", 2809, "马杜克·布莱克波尔", 289),
        hit("11/17/2026 20:02:04.0000", &RAVEL, &SCHOLOMANCE_TRASH, 100),
        boss_end("11/17/2026 20:02:19.0000", 2813, "维克图斯", false),
        boss_end("11/17/2026 20:02:19.0130", 2809, "马杜克·布莱克波尔", false),
        boss_start("11/17/2026 20:04:03.0000", 2809, "马杜克·布莱克波尔", 289),
        boss_start("11/17/2026 20:04:03.0130", 2813, "维克图斯", 289),
        boss_end("11/17/2026 20:04:19.0000", 2813, "维克图斯", true),
        boss_end("11/17/2026 20:04:19.0130", 2809, "马杜克·布莱克波尔", true),
    ]
    .concat();
    let index = index_bytes(log.as_bytes());
    let runs: Vec<_> = index.fights.iter().filter(|fight| fight.is_run()).collect();
    assert_eq!(runs.len(), 1);
    let run = runs[0];
    assert_eq!(run.start_offset, HEADER.len() as u64);
    assert_eq!((run.instance_id, run.difficulty), (289, 1));
    let bosses: Vec<_> = index
        .fights
        .iter()
        .filter(|fight| fight.encounter_id != 0)
        .collect();
    assert_eq!(
        bosses
            .iter()
            .map(|fight| (fight.encounter_id, fight.outcome))
            .collect::<Vec<_>>(),
        [
            (2813, Outcome::Wipe),
            (2809, Outcome::Wipe),
            (2809, Outcome::Kill),
            (2813, Outcome::Kill),
        ]
    );
    assert!(
        bosses
            .iter()
            .all(|fight| fight.run_index == Some(run.index))
    );
}

#[test]
fn an_outdoor_name_does_not_imply_a_dungeon_but_an_encounter_map_can_anchor_one() {
    let log = [
        HEADER.to_string(),
        zone("11/17/2026 20:00:00.0000", 0, "达拉然城", 0),
        boss_start("11/17/2026 20:00:10.0000", 9001, "户外首领", 0),
        boss_end("11/17/2026 20:00:15.0000", 9001, "户外首领", true),
        boss_start("11/17/2026 20:00:20.0000", 9002, "副本首领", 2959),
        boss_end("11/17/2026 20:00:25.0000", 9002, "副本首领", true),
    ]
    .concat();
    let index = index_bytes(log.as_bytes());
    let [outdoor, run, boss] = index.fights.as_slice() else {
        panic!("expected an outdoor pull, a run and a boss")
    };
    assert_eq!(outdoor.run_index, None);
    assert_eq!(run.instance_id, 2959);
    assert_eq!(boss.run_index, Some(run.index));
}

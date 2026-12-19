use openlogs_index::{ForeverRaid, GameFlavor, Outcome, RunKind, index_bytes};

fn header(build: &str, project: &str) -> String {
    format!(
        "11/5/2026 02:00:00.0000  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,{build}{project}\n"
    )
}

#[test]
fn forever_1_60_can_identify_a_log_without_a_project_id() {
    for (build, project, expected) in [
        ("1.60", "", Some(GameFlavor::Forever)),
        ("1.60.1", ",PROJECT_ID,", Some(GameFlavor::Forever)),
        ("1.60.1.71346", "", Some(GameFlavor::Forever)),
        ("1.60.1.71346", ",PROJECT_ID,1", Some(GameFlavor::Retail)),
        ("1.60.1.71346", ",PROJECT_ID,0", Some(GameFlavor::Other(0))),
        ("1.15.2", ",PROJECT_ID,2", Some(GameFlavor::ClassicEra)),
        ("12.1.0", ",PROJECT_ID,18", Some(GameFlavor::Forever)),
        ("1.600.1", "", None),
        ("1.60.", "", None),
        ("1.60.beta", "", None),
        ("1.60.1.71346.2", "", None),
    ] {
        let log = header(build, project);
        assert_eq!(index_bytes(log.as_bytes()).flavor, expected, "{log}");
    }
}

#[test]
fn forever_raid_metadata_and_pull_outcomes_follow_the_map() {
    for (map, raid, size, bosses, json, encounter, zone) in [
        (
            3052,
            ForeverRaid::BarrowDeeps,
            10,
            8,
            "barrowDeeps",
            3483,
            "深穴",
        ),
        (
            2981,
            ForeverRaid::HyjalSummit,
            20,
            13,
            "hyjalSummit",
            3339,
            "海加尔峰",
        ),
        (
            249,
            ForeverRaid::OnyxiasLair,
            40,
            1,
            "onyxiasLair",
            1084,
            "奥妮克希亚的巢穴",
        ),
    ] {
        assert_eq!(ForeverRaid::from_map_id(map), Some(raid));
        assert_eq!(raid.group_size(), size);
        assert_eq!(raid.encounter_count(), bosses);
        assert_eq!(serde_json::to_value(raid).unwrap(), json);

        for difficulty in [0, 1, 2] {
            let log = header("1.60.1.71346", ",PROJECT_ID,18")
                + &format!(
                    "11/5/2026 02:00:01.0000  ZONE_CHANGE,{map},\"{zone}\",{difficulty}\n\
                     11/5/2026 02:00:02.0000  ENCOUNTER_START,{encounter},\"Boss\",{difficulty},{size},{map}\n\
                     11/5/2026 02:00:03.0000  ENCOUNTER_END,{encounter},\"Boss\",{difficulty},{size},1,1000\n\
                     11/5/2026 02:01:02.0000  ENCOUNTER_START,{encounter},\"Boss\",{difficulty},{size},0\n\
                     11/5/2026 02:01:03.0000  ENCOUNTER_END,{encounter},\"Boss\",{difficulty},{size},0,1000\n\
                     11/5/2026 02:02:02.0000  ENCOUNTER_START,{encounter},\"Boss\",{difficulty},{size},{map}\n"
                );
            let index = index_bytes(log.as_bytes());
            assert_eq!(index.broken_lines, 0);
            assert_eq!(index.fights.len(), 3, "map {map}, difficulty {difficulty}");
            for (fight, outcome) in
                index
                    .fights
                    .iter()
                    .zip([Outcome::Kill, Outcome::Wipe, Outcome::Incomplete])
            {
                assert_eq!(fight.forever_raid(index.flavor), Some(raid));
                assert_eq!(fight.forever_raid(Some(GameFlavor::Retail)), None);
                assert_eq!(fight.forever_raid(None), None);
                assert_eq!(fight.outcome, outcome);
                assert_eq!(fight.instance_id, map);
                assert_eq!(fight.zone.as_deref(), Some(zone));
                assert_eq!(fight.difficulty, difficulty);
                assert_eq!(fight.run, None);
                assert_eq!(fight.run_index, None);
            }
        }
    }
}

#[test]
fn encounter_fallback_only_applies_without_a_known_map() {
    let log = header("1.60.1", ",PROJECT_ID,")
        + "11/5/2026 02:00:01.0000  ENCOUNTER_START,1084,\"Onyxia\",0,40,0\n\
           11/5/2026 02:00:02.0000  ENCOUNTER_START,3350,\"Unknown boss\",0,20,0\n\
           11/5/2026 02:00:03.0000  ENCOUNTER_START,3483,\"Boss\",0,10,2981\n\
           11/5/2026 02:00:04.0000  ENCOUNTER_START,1084,\"Onyxia\",0,40,1\n";
    let index = index_bytes(log.as_bytes());
    let raids: Vec<_> = index
        .fights
        .iter()
        .map(|fight| fight.forever_raid(index.flavor))
        .collect();
    assert_eq!(
        raids,
        [
            Some(ForeverRaid::OnyxiasLair),
            None,
            Some(ForeverRaid::HyjalSummit),
            None
        ]
    );
}

#[test]
fn every_verified_encounter_can_identify_a_raid_without_a_map() {
    for (raid, encounters, difficulty) in [
        (ForeverRaid::BarrowDeeps, 3483..=3491, 256),
        (ForeverRaid::HyjalSummit, 3337..=3349, 255),
        (ForeverRaid::OnyxiasLair, 1084..=1084, 186),
    ] {
        for encounter in encounters {
            let size = raid.group_size();
            let log = header("1.60.1.71346", ",PROJECT_ID,18")
                + &format!(
                    "12/10/2026 08:00:01.0000  ENCOUNTER_START,{encounter},\"Boss\",{difficulty},{size},0\n\
                     12/10/2026 08:01:01.0000  ENCOUNTER_END,{encounter},\"Boss\",{difficulty},{size},1,60000\n"
                );
            let index = index_bytes(log.as_bytes());
            let [fight] = &index.fights[..] else {
                panic!("expected one raid fight for encounter {encounter}");
            };
            assert_eq!(fight.forever_raid(index.flavor), Some(raid));
            assert_eq!(fight.outcome, Outcome::Kill);
            assert_eq!(fight.run_index, None);
        }
    }
}

#[test]
fn a_named_raid_zone_supplies_the_map_when_the_log_omits_it() {
    for (zone, map, encounter, difficulty, size) in [
        ("深穴", 3052, 3488, 243, 10),
        ("Hyjal Summit", 2981, 3349, 242, 20),
        ("奥妮克希亚的巢穴", 249, 1084, 9, 40),
    ] {
        let log = header("1.60.1.71346", ",PROJECT_ID,18")
            + &format!(
                "12/10/2026 08:00:01.0000  ZONE_CHANGE,0,\"{zone}\",{difficulty}\n\
                 12/10/2026 08:00:02.0000  ENCOUNTER_START,{encounter},\"Boss\",{difficulty},{size},0\n\
                 12/10/2026 08:01:02.0000  ENCOUNTER_END,{encounter},\"Boss\",{difficulty},{size},1,60000\n"
            );
        let index = index_bytes(log.as_bytes());
        let [fight] = &index.fights[..] else {
            panic!("expected one raid fight in {zone}");
        };
        assert_eq!(fight.instance_id, map);
        assert_eq!(fight.zone.as_deref(), Some(zone));
        assert_eq!(
            fight.forever_raid(index.flavor),
            ForeverRaid::from_map_id(map)
        );
        assert_eq!(fight.run_index, None);
    }
}

#[test]
fn a_raid_encounter_with_its_own_map_leaves_a_stale_dungeon_visit() {
    let log = header("1.60.1", ",PROJECT_ID,18")
        + "11/5/2026 02:00:01.0000  ZONE_CHANGE,230,\"Blackrock Depths\",1\n\
           11/5/2026 02:00:02.0000  ENCOUNTER_START,227,\"Gerstahn\",1,5,230\n\
           11/5/2026 02:00:03.0000  ENCOUNTER_END,227,\"Gerstahn\",1,5,1,1000\n\
           11/5/2026 02:00:04.0000  ENCOUNTER_START,1084,\"Onyxia\",2,40,249\n\
           11/5/2026 02:00:05.0000  ENCOUNTER_END,1084,\"Onyxia\",2,40,1,1000\n";
    let index = index_bytes(log.as_bytes());
    let [dungeon, dungeon_boss, raid_boss] = &index.fights[..] else {
        panic!("{:?}", index.fights)
    };
    assert_eq!(dungeon.run, Some(RunKind::Dungeon));
    assert_eq!(dungeon.outcome, Outcome::Ended);
    assert_eq!(dungeon_boss.run_index, Some(dungeon.index));
    assert_eq!(
        raid_boss.forever_raid(index.flavor),
        Some(ForeverRaid::OnyxiasLair)
    );
    assert_eq!(raid_boss.run_index, None);
    assert_eq!(raid_boss.zone, None);
    assert!(dungeon.end_offset <= raid_boss.start_offset);
}

#[test]
fn a_zone_name_change_at_zero_map_id_ends_the_previous_forever_pull() {
    let log = header("1.60.1", ",PROJECT_ID,18")
        + "11/5/2026 02:00:01.0000  ZONE_CHANGE,0,\"First zone\",0\n\
           11/5/2026 02:00:02.0000  ENCOUNTER_START,1084,\"Onyxia\",0,40,0\n\
           11/5/2026 02:00:03.0000  ZONE_CHANGE,0,\"Different zone\",0\n\
           11/5/2026 02:00:04.0000  ENCOUNTER_END,1084,\"Onyxia\",0,40,1,2000\n";
    let index = index_bytes(log.as_bytes());
    assert_eq!(index.fights.len(), 1);
    let fight = &index.fights[0];
    assert_eq!(fight.zone.as_deref(), Some("First zone"));
    assert_eq!(fight.outcome, Outcome::Incomplete);
    assert_eq!(fight.duration_ms, 0);
}

#[test]
fn retail_keeps_the_same_dungeon_difficulty_and_an_explicit_map() {
    let log = header("1.60.1", ",PROJECT_ID,1")
        + "11/5/2026 02:00:01.0000  ZONE_CHANGE,249,\"Some zone\",1\n\
           11/5/2026 02:00:02.0000  ENCOUNTER_START,1084,\"Boss\",1,5,0\n\
           11/5/2026 02:00:03.0000  ENCOUNTER_END,1084,\"Boss\",1,5,1,1000\n";
    let index = index_bytes(log.as_bytes());
    let [dungeon, boss] = &index.fights[..] else {
        panic!("{:?}", index.fights)
    };
    assert_eq!(dungeon.run, Some(RunKind::Dungeon));
    assert_eq!(boss.run_index, Some(dungeon.index));
    assert_eq!(boss.instance_id, 0);
    assert_eq!(boss.forever_raid(index.flavor), None);
}

use openlogs_gamedata::DungeonTable;
use openlogs_parser::Timestamp;
use openlogs_wasm::{DataGame, Engine};
use serde_json::{Value, json};

const FIXTURE: &str = include_str!("../../openlogs-index/tests/fixtures/mini_raid.txt");
/// A synthetic +12 in the real line format.
const MYTHIC_PLUS: &str = include_str!("../../openlogs-index/tests/fixtures/mythic_plus.txt");
const FAELAN: &str = "Faelan";
/// In pull 1 only.
const PYRRIN: &str = "Pyrrin";

fn whole_pull() -> Value {
    json!({ "startMs": null, "endMs": null, "attribution": "augmented", "includeOverkill": false })
}

fn open(log: &str) -> (Engine, Value) {
    open_with(Engine::default(), log)
}

/// The view's runs and boss pulls, without combat pulls.
fn runs_and_boss_pulls(view: &Value) -> Vec<&Value> {
    view["fights"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|f| f["combat"].is_null())
        .collect()
}

fn open_with(mut engine: Engine, log: &str) -> (Engine, Value) {
    engine.begin_index();
    for chunk in log.as_bytes().chunks(4096) {
        engine.index_feed(chunk);
    }
    let view = engine.finish_index("log-1", "WoWCombatLog-100726_185823.txt", log.len() as u64);
    (engine, serde_json::from_str(&view).unwrap())
}

fn load(engine: &mut Engine, log: &str, fight: u32) {
    let (part, start) = part_of(engine, log, fight);
    engine.load_fight(part, start, fight).unwrap();
}

fn part_of<'a>(engine: &Engine, log: &'a str, fight: u32) -> (&'a [u8], u64) {
    let (start, end) = engine.fight_range(fight).unwrap();
    (
        &log.as_bytes()[start as usize..(end as usize).min(log.len())],
        start,
    )
}

fn feed_set(engine: &mut Engine, log: &str, fights: &[u32], commands: Value) -> Vec<Value> {
    engine
        .set_begin(fights.to_vec(), &commands.to_string())
        .unwrap();
    for &fight in fights {
        let (part, start) = part_of(engine, log, fight);
        engine.set_feed(part, start, fight).unwrap();
    }
    serde_json::from_str(&engine.set_finish().unwrap()).unwrap()
}

fn call(engine: &Engine, command: &str, args: Value) -> Value {
    serde_json::from_str(&engine.call(command, &args.to_string()).unwrap()).unwrap()
}

fn call_err(engine: &Engine, command: &str, args: Value) -> String {
    engine.call(command, &args.to_string()).unwrap_err()
}

#[test]
fn forever_overview_uses_the_appropriate_consumables_in_the_logged_language() {
    let log = FIXTURE
        .replace("BUILD_VERSION,12.1.0,PROJECT_ID,1", "BUILD_VERSION,1.60.1,PROJECT_ID,18")
        .replace(
            "10/7/2026 19:03:05.0000  UNIT_DIED",
            concat!(
                "10/7/2026 19:03:04.5000  SPELL_CAST_SUCCESS,Player-4101-8E8C0182,\"Faelan-Emberfall-EU\",0x512,0x80000000,Player-4101-8E8C0182,\"Faelan-Emberfall-EU\",0x512,0x80000000,17534,\"治疗药水\",0x1,Player-4101-8E8C0182,0000000000000000,890400,890400,3743,3599,1197,907,173,0,0,250000,250000,0,1517.68,1.40,2610,4.7175,332\n",
                "10/7/2026 19:03:05.0000  UNIT_DIED"
            ),
        );
    let (mut engine, _) = open(&log);
    load(&mut engine, &log, 1);
    let overview = call(
        &engine,
        "quick_overview",
        json!({"fightIndex": 1, "filter": null}),
    );
    let uses = overview["consumables"].as_array().unwrap();
    assert_eq!(uses.len(), 1);
    assert_eq!(uses[0]["spellId"], 17534);
    assert_eq!(overview["spells"]["17534"]["name"], "治疗药水");
}

fn assert_camel_case_keys(value: &Value, at: &str) {
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                assert!(!key.contains('_'), "{at}.{key}");
                assert_camel_case_keys(child, &format!("{at}.{key}"));
            }
        }
        Value::Array(items) => {
            for item in items {
                assert_camel_case_keys(item, at);
            }
        }
        _ => {}
    }
}

#[test]
fn opening_a_log_lists_its_pulls_and_a_stored_index_reopens_it() {
    let (engine, view) = open(FIXTURE);
    assert_eq!(view["cacheHit"], false);
    assert_eq!(view["game"], json!({ "kind": "retail" }));
    let first = &view["fights"][0];
    assert_eq!(
        (
            &first["index"],
            &first["name"],
            &first["outcome"],
            &first["difficultyLabel"],
            &first["playerCount"],
            &first["durationMs"],
        ),
        (
            &json!(1),
            &json!("Ula'tek"),
            &json!("wipe"),
            &json!("Heroic"),
            &json!(2),
            &json!(60_000)
        )
    );
    let start = Timestamp::parse("10/7/2026 19:03:02.0762").unwrap();
    assert_eq!(first["startUnixMs"], start.0 / 1000);
    assert_eq!(view["fights"][2]["outcome"], "incomplete");

    let mut reopened = Engine::default();
    let restored: Value = serde_json::from_str(
        &reopened
            .restore_index(
                &engine.index_json(),
                "log-1",
                "WoWCombatLog-100726_185823.txt",
                1,
            )
            .unwrap(),
    )
    .unwrap();
    assert_eq!(restored["cacheHit"], true);
    assert_eq!(restored["fights"], view["fights"]);
    load(&mut reopened, FIXTURE, 1);
    assert_eq!(
        call(
            &reopened,
            "damage_done_report",
            json!({ "fightIndex": 1, "filter": whole_pull() })
        )["total"],
        367_019_940
    );
}

#[test]
fn a_readable_but_outdated_index_does_not_replace_the_open_log() {
    let (mut engine, _) = open(FIXTURE);
    load(&mut engine, FIXTURE, 1);
    let current = engine.index_json();
    let mut stale: Value = serde_json::from_str(&current).unwrap();
    // v29 could lose every carried flask after a slightly out-of-order event.
    stale["format_version"] = json!(29);
    stale["fights"] = json!([]);
    let result = engine.restore_index(&stale.to_string(), "old", "old.txt", 1);
    assert!(result.is_err());
    assert_eq!(engine.index_json(), current);
    assert!(engine.touch_fight(1));
}

#[test]
fn all_forever_natural_flasks_survive_death_and_cached_reopens_until_expiry() {
    // Faelan dies during the first pull. The next line after ENCOUNTER_END
    // arrives 1 ms out of order, as in the Forever log.
    let (header, rest) = FIXTURE.split_once("10/7/2026 19:02:40").unwrap();
    let header = header.replace("12.1.0,PROJECT_ID,1", "1.60.1,PROJECT_ID,18");
    let first = &rest[..rest.find("10/7/2026 19:10:00").unwrap()];
    let pull = format!("10/7/2026 19:02:40{first}");
    let next = pull.replace("10/7/2026 19:", "10/7/2026 20:");
    let expired = pull.replace("10/7/2026 19:", "10/7/2026 21:");
    let faelan = r#"Player-4101-8E8C0182,"Faelan-Emberfall-EU",0x512,0x80000000"#;
    for flask in 1293740..=1293743 {
        let log = format!(
            "{header}\
             10/7/2026 19:00:00.0000  SPELL_AURA_APPLIED,{faelan},{faelan},{flask},\"Natural flask\",0x1,BUFF\n\
             10/7/2026 19:00:01.0000  SPELL_AURA_APPLIED,{faelan},{faelan},1250920,\"Elixir\",0x1,BUFF\n\
             {pull}\
             10/7/2026 19:04:02.0752  SPELL_AURA_REMOVED,{faelan},{faelan},13555,\"Other\",0x1,BUFF\n\
             10/7/2026 19:04:20.0000  SPELL_RESURRECT,Player-4101-77D4A765,\"Pyrrin\",0x514,0x0,{faelan},20484,\"Rebirth\",0x8\n\
             {next}{expired}"
        );
        let (engine, _) = open(&log);
        let mut restored = Engine::default();
        restored
            .restore_index(&engine.index_json(), "log", "log.txt", log.len() as u64)
            .unwrap();
        for fight in 1..=3 {
            load(&mut restored, &log, fight);
            let overview = call(
                &restored,
                "quick_overview",
                json!({"fightIndex": fight, "filter": null}),
            );
            let players = overview["preparation"][0]["players"].as_array().unwrap();
            let flasks: Vec<_> = players
                .iter()
                .filter_map(|player| player["priorFlask"].as_u64())
                .collect();
            assert_eq!(flasks, if fight < 3 { vec![flask] } else { vec![] });
            assert_eq!(
                players
                    .iter()
                    .any(|p| p["priorTimedBuffs"] == json!([1250920])),
                fight == 1
            );
        }
    }
}

#[test]
fn a_grown_log_lists_settled_pulls_and_keeps_the_complete_ones_loaded() {
    let pull_2_start = FIXTURE.find("19:10:00.0000").unwrap();
    let cut = pull_2_start + FIXTURE[pull_2_start..].find('\n').unwrap() + 1;
    let (head, rest) = FIXTURE.split_at(cut);
    let (mut engine, first) = open(head);
    assert_eq!(first["fights"][1]["outcome"], "incomplete");
    load(&mut engine, head, 1);

    engine.index_feed(rest.as_bytes());
    let refreshed: Value = serde_json::from_str(&engine.refresh_index(
        "log-1",
        "WoWCombatLog-100726_185823.txt",
        FIXTURE.len() as u64,
        false,
    ))
    .unwrap();
    let (reference, whole) = open(FIXTURE);
    let listed = refreshed["fights"].as_array().unwrap();
    assert_eq!(listed.len(), 2);
    assert_eq!(listed[1]["outcome"], "wipe");
    for (grown, complete) in listed.iter().zip(whole["fights"].as_array().unwrap()) {
        assert_eq!(grown, complete);
    }
    assert!(engine.touch_fight(1));
    assert_eq!(
        serde_json::from_str::<Value>(&engine.snapshot_json()).unwrap(),
        serde_json::from_str::<Value>(&reference.index_json()).unwrap()
    );
}

#[test]
fn unusable_input_fails_with_a_message() {
    let (_, view) = open("shopping list\nmilk, eggs\n");
    assert_eq!(view["fights"], json!([]));
    assert!(view["warnings"].as_array().unwrap().iter().any(|w| {
        w.as_str()
            .unwrap()
            .contains("does not look like a WoW combat log")
    }));

    let (mut engine, _) = open(FIXTURE);
    assert_eq!(
        engine.fight_range(9).unwrap_err(),
        "Pull 9 does not exist in this log."
    );
    assert_eq!(
        call_err(
            &engine,
            "quick_overview",
            json!({ "fightIndex": 1, "filter": null })
        ),
        "Pull 1 is not loaded."
    );
    load(&mut engine, FIXTURE, 1);
    assert_eq!(
        call_err(
            &engine,
            "compare_pulls",
            json!({ "fightA": 1, "fightB": 9, "attribution": "augmented", "includeOverkill": false })
        ),
        "Pull 9 does not exist in this log."
    );
    let not_a_player =
        json!({ "fightIndex": 1, "player": 0, "metric": "damage", "filter": whole_pull() });
    assert_eq!(
        call_err(&engine, "player_detail", not_a_player),
        "Actor 0 is not a player of this pull"
    );
    let nobody = json!({ "fightIndex": 1, "name": "Nobody", "filter": whole_pull() });
    assert_eq!(
        call_err(&engine, "target_detail", nobody),
        "No enemy named Nobody in this pull"
    );
}

#[test]
fn every_report_reaches_the_ui_with_camel_case_keys() {
    let (mut engine, _) = open(FIXTURE);
    load(&mut engine, FIXTURE, 1);
    load(&mut engine, FIXTURE, 3);
    let pull = |extra: Value| {
        let mut args = json!({ "fightIndex": 1, "filter": whole_pull() });
        args.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        args
    };

    let damage = call(&engine, "damage_done_report", pull(json!({})));
    assert_eq!(
        damage["total"], 367_019_940,
        "Faelan's two Arcane Barrages without the killing blow's 10M overkill"
    );
    let with_overkill = json!({ "startMs": null, "endMs": null, "attribution": "augmented", "includeOverkill": true });
    assert_eq!(
        call(
            &engine,
            "damage_done_report",
            pull(json!({ "filter": with_overkill }))
        )["total"],
        377_019_940
    );
    let faelan = damage["players"][0]["player"].clone();
    let reattributed = json!({ "startMs": null, "endMs": null, "attribution": "reattributed", "includeOverkill": false });
    let player = call(
        &engine,
        "player_detail",
        pull(json!({ "player": faelan, "metric": "damage", "filter": reattributed })),
    );
    assert_eq!(player["attribution"], "reattributed");
    let top_target = call(&engine, "target_detail", pull(json!({ "name": "" })));
    assert_eq!(
        top_target["name"], top_target["enemies"][0]["name"],
        "an empty name opens the most damaged enemy"
    );

    let scope = json!({ "perspective": "friendly", "source": [], "target": [], "ability": [] });
    let breakdown = call(
        &engine,
        "breakdown_report",
        pull(json!({ "scope": scope, "metric": "damageDone", "group": "source" })),
    );
    assert_eq!(breakdown["group"], "source");
    assert!(!breakdown["rows"].as_array().unwrap().is_empty());
    let options = call(
        &engine,
        "filter_options",
        pull(json!({ "scope": scope, "metric": "damageDone", "dimension": "ability" })),
    );
    let abilities = options.as_array().unwrap();
    assert!(!abilities.is_empty());
    assert!(abilities.iter().all(|o| o["value"]["kind"] == "ability"));

    let events = call(
        &engine,
        "events",
        pull(json!({
            "scope": scope,
            "metric": "damageDone",
            "options": { "beginCasts": true },
            "page": { "kind": "from", "offset": 0, "limit": 60 }
        })),
    );
    assert_eq!(events["total"], 2, "Faelan's two Arcane Barrages");
    assert_eq!(events["rows"][0]["event"], "SPELL_DAMAGE");
    let timeline = call(
        &engine,
        "timeline",
        pull(json!({
            "scope": scope,
            "metric": "casts",
            "lanes": "source",
            "window": { "startMs": 0, "endMs": 20000 }
        })),
    );
    assert_eq!(timeline["axis"], "source");
    let player_overview = call(
        &engine,
        "player_overview",
        pull(json!({ "player": faelan })),
    );
    assert_eq!(player_overview["setup"]["kind"], "logged");
    let setup_table = call(&engine, "setup_table", json!({ "fightIndex": 1 }));
    let faelan_row = setup_table["rows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["actorId"] == faelan)
        .unwrap();
    assert_eq!(faelan_row["setup"]["kind"], "logged");
    let reports = [
        ("breakdown", breakdown),
        ("options", options),
        (
            "overview",
            call(
                &engine,
                "quick_overview",
                json!({ "fightIndex": 1, "filter": null }),
            ),
        ),
        ("damage", damage),
        ("healing", call(&engine, "healing_report", pull(json!({})))),
        (
            "taken",
            call(&engine, "damage_taken_report", pull(json!({}))),
        ),
        ("player", player),
        ("player overview", player_overview),
        ("setup table", setup_table),
        (
            "ability",
            call(
                &engine,
                "ability_detail",
                pull(json!({ "player": faelan, "spell": 44425, "pet": null, "metric": "damage" })),
            ),
        ),
        ("target", top_target),
        ("deaths", call(&engine, "deaths_report", pull(json!({})))),
        (
            "kills",
            call(
                &engine,
                "deaths_report",
                pull(json!({ "scope": { "perspective": "enemy" } })),
            ),
        ),
        (
            "casts",
            call(
                &engine,
                "casts_report",
                pull(json!({ "scope": scope, "group": "source", "hideProcs": true })),
            ),
        ),
        (
            "auras",
            call(
                &engine,
                "auras_report",
                pull(
                    json!({ "scope": { "perspective": "enemy" }, "kind": "debuffs", "group": "ability" }),
                ),
            ),
        ),
        (
            "interrupts",
            call(
                &engine,
                "interrupts_report",
                pull(json!({ "scope": scope, "group": "source" })),
            ),
        ),
        (
            "resources",
            call(&engine, "resources_report", pull(json!({}))),
        ),
        (
            "comparison",
            call(
                &engine,
                "compare_pulls",
                json!({ "fightA": 1, "fightB": 3, "attribution": "augmented", "includeOverkill": false }),
            ),
        ),
        ("replay", call(&engine, "replay", pull(json!({})))),
        ("events", events),
        ("timeline", timeline),
    ];
    for (name, json) in reports {
        assert_camel_case_keys(&json, name);
    }

    let set = feed_set(
        &mut engine,
        FIXTURE,
        &[1, 3],
        json!([
            { "command": "quick_overview", "args": { "filter": null } },
            { "command": "damage_done_report", "args": { "filter": whole_pull() } },
            { "command": "healing_report", "args": { "filter": whole_pull() } },
            { "command": "damage_taken_report", "args": { "filter": whole_pull() } },
            { "command": "breakdown_report", "args": { "filter": whole_pull(), "scope": scope, "metric": "damageDone", "group": "source" } },
            { "command": "filter_options", "args": { "filter": whole_pull(), "metric": "damageDone", "dimension": "ability" } },
            { "command": "deaths_report", "args": { "filter": whole_pull() } },
            { "command": "casts_report", "args": { "filter": whole_pull(), "scope": scope, "group": "source", "hideProcs": true } },
            { "command": "auras_report", "args": { "filter": whole_pull(), "scope": { "perspective": "enemy" }, "kind": "debuffs", "group": "ability" } },
            { "command": "interrupts_report", "args": { "filter": whole_pull(), "scope": scope, "group": "source" } },
        ]),
    );
    assert_eq!(set.len(), 10);
    assert_eq!(set[0]["pulls"].as_array().unwrap().len(), 2);
    assert_camel_case_keys(&Value::Array(set), "set");
}

fn single_pull_damage(fight: u32) -> Value {
    let (mut engine, _) = open(FIXTURE);
    load(&mut engine, FIXTURE, fight);
    call(
        &engine,
        "damage_done_report",
        json!({ "fightIndex": fight, "filter": whole_pull() }),
    )
}

#[test]
fn overview_preparation_preserves_per_pull_participation_and_carried_actor_ids() {
    let (mut engine, _) = open(FIXTURE);
    let data = feed_set(
        &mut engine,
        FIXTURE,
        &[1, 3],
        json!([
            { "command": "quick_overview", "args": { "filter": null } }
        ]),
    )
    .remove(0);
    let overview = &data["overview"];
    let players = overview["players"].as_array().unwrap();
    let id = |name| players.iter().find(|p| p["name"] == name).unwrap()["actorId"].clone();
    let pyrrin = id(PYRRIN);
    let faelan = id(FAELAN);
    let pulls = overview["preparation"].as_array().unwrap();
    assert_eq!(pulls.len(), 2);
    let rows = |i: usize| pulls[i]["players"].as_array().unwrap();
    assert_eq!(
        rows(0).iter().find(|p| p["player"] == pyrrin).unwrap()["auraIds"],
        json!([1126])
    );
    assert!(rows(0).iter().any(|p| p["player"] == faelan));
    assert!(!rows(1).iter().any(|p| p["player"] == pyrrin));
    let carried = rows(1).iter().find(|p| p["player"] == faelan).unwrap();
    assert!(carried["atMs"].is_null());
    assert!(carried["auraIds"].is_null());
    assert!(carried["weapons"].is_null());
}

#[test]
fn titan_opening_preparation_merges_two_pulls_and_keeps_missing_evidence_unknown() {
    let stats = "1668,249,3071,240,278,264,107,141,24,24,24,37,37,37,264,264,264,104,0,0,28732,0";
    let empty = ["(0,0,(),(),())"; 15].join(",");
    let gear = format!(
        "[{empty},(264742,245,(3789,3266,0),(),()),(0,0,(),(),()),(0,0,(),(),()),(0,0,(),(),())]"
    );
    let log = format!(
        "8/14/2026 18:43:26.0000  COMBAT_LOG_VERSION,9,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,3.80.2,PROJECT_ID,11\n\
8/14/2026 18:44:00.0000  ENCOUNTER_START,724,Test Boss,4,2\n\
8/14/2026 18:44:00.0100  COMBATANT_INFO,Player-1-A,1,{stats},(0,54,17),(),{gear},[Player-1-A,25780,1],0,0,(0)\n\
8/14/2026 18:44:00.0100  COMBATANT_INFO,Player-1-B,1,{stats},(11,5,55),(),{gear},[Player-1-B,48934,1],0,0,(0)\n\
8/14/2026 18:44:20.0000  ENCOUNTER_END,724,Test Boss,4,2,0\n\
8/14/2026 18:46:00.0000  ENCOUNTER_START,724,Test Boss,4,2\n\
8/14/2026 18:46:00.0120  COMBATANT_INFO,Player-1-B,1,{stats},(11,5,55),(),{gear}\n\
8/14/2026 18:46:10.0000  SPELL_AURA_APPLIED,Player-1-C,\"Active-Titan\",0x514,0x80000000,Player-1-C,\"Active-Titan\",0x514,0x80000000,48934,\"Blessing\",0x2,BUFF\n\
8/14/2026 18:46:20.0000  ENCOUNTER_END,724,Test Boss,4,2,1"
    );
    let (mut engine, view) = open(&log);
    assert_eq!(view["dataGame"], "titan");
    let report = feed_set(
        &mut engine,
        &log,
        &[1, 2],
        json!([{ "command": "quick_overview", "args": { "filter": null } }]),
    )
    .remove(0);
    let pulls = report["overview"]["preparation"].as_array().unwrap();
    assert_eq!(pulls.len(), 2);
    let first = pulls[0]["players"].as_array().unwrap();
    let second = pulls[1]["players"].as_array().unwrap();
    assert_eq!((first.len(), second.len()), (2, 2));
    let shared = first
        .iter()
        .find(|p| p["auraIds"] == json!([48934]))
        .unwrap();
    let used = second
        .iter()
        .find(|p| p["player"] == shared["player"])
        .unwrap();
    assert_eq!(used["atMs"], 12);
    assert!(used["auraIds"].is_null());
    assert_eq!(
        used["weapons"][0],
        json!({ "slot": "mainHand", "itemId": 264742, "temporaryEnchantId": 3266 })
    );
    let without_snap = second
        .iter()
        .find(|p| p["player"] != shared["player"])
        .unwrap();
    assert!(without_snap["atMs"].is_null());
    assert!(without_snap["weapons"].is_null());
    assert!(without_snap["auraIds"].is_null());
}

#[test]
fn pandaria_opening_preparation_merges_pulls_without_borrowing_a_previous_snapshot() {
    let stats = "1668,249,3071,240,278,264,107,141,24,24,24,37,37,37,264,264,264,104,0,0,28732,-1";
    let empty = ["(0,0,(),(),())"; 15].join(",");
    let gear =
        format!("[{empty},(104407,580,(4804,3345,0),(),(95346,90)),(0,0,(),(),()),(0,0,(),(),())]");
    let log = format!(
        "12/7/2026 18:22:37.0000  COMBAT_LOG_VERSION,9,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,5.5.4,PROJECT_ID,19\n\
12/7/2026 18:23:00.0000  ENCOUNTER_START,846,Test Boss,3,2,1136,19\n\
12/7/2026 18:23:00.0010  COMBATANT_INFO,Player-1-A,1,{stats},(,0,0,0,1,1,0,-1),(),{gear},[Player-1-A,113742,1],0,0,(0)\n\
12/7/2026 18:23:00.0020  COMBATANT_INFO,Player-1-B,1,{stats},(,0,0,0,1,1,0,-1),(),{gear},[Player-1-B,1459,1],0,0,(0)\n\
12/7/2026 18:23:20.0000  ENCOUNTER_END,846,Test Boss,3,2,0\n\
12/7/2026 18:24:00.0000  ENCOUNTER_START,846,Test Boss,3,2,1136,19\n\
12/7/2026 18:24:00.0020  COMBATANT_INFO,Player-1-B,1,{stats},(,0,0,0,1,1,0,-1),(),{gear},[],0,0,(0)\n\
12/7/2026 18:24:10.0000  SPELL_AURA_APPLIED,Player-1-C,\"Active-Pandaria\",0x514,0x80000000,Player-1-C,\"Active-Pandaria\",0x514,0x80000000,1459,\"Intellect\",0x40,BUFF\n\
12/7/2026 18:24:20.0000  ENCOUNTER_END,846,Test Boss,3,2,1"
    );
    let (mut engine, view) = open(&log);
    assert_eq!(view["dataGame"], "pandaria");
    let report = feed_set(
        &mut engine,
        &log,
        &[1, 2],
        json!([{ "command": "quick_overview", "args": { "filter": null } }]),
    )
    .remove(0);
    let pulls = report["overview"]["preparation"].as_array().unwrap();
    assert_eq!(pulls.len(), 2);
    let first = pulls[0]["players"].as_array().unwrap();
    let second = pulls[1]["players"].as_array().unwrap();
    assert_eq!((first.len(), second.len()), (2, 2));
    let known = first
        .iter()
        .find(|p| p["auraIds"] == json!([1459]))
        .unwrap();
    let carried = second
        .iter()
        .find(|p| p["player"] == known["player"])
        .unwrap();
    assert_eq!(carried["atMs"], 2);
    assert_eq!(carried["auraIds"], json!([]));
    assert_eq!(
        carried["weapons"],
        json!([{ "slot": "mainHand", "itemId": 104407, "temporaryEnchantId": 3345 }])
    );
    let without_snap = second
        .iter()
        .find(|p| p["player"] != known["player"])
        .unwrap();
    assert!(
        without_snap["atMs"].is_null()
            && without_snap["auraIds"].is_null()
            && without_snap["weapons"].is_null()
    );
}

fn total_of(report: &Value, name: &str) -> u64 {
    let id = actor_id_of(report, name);
    report["players"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["player"] == id)
        .map_or(0, |p| p["total"].as_u64().unwrap())
}

fn actor_id_of(report: &Value, name: &str) -> Value {
    report["roster"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == name)
        .map(|p| p["actorId"].clone())
        .unwrap()
}

fn set_damage() -> Value {
    json!([{ "command": "damage_done_report", "args": { "filter": whole_pull() } }])
}

#[test]
fn a_set_pass_sums_damage_over_its_pulls() {
    let (mut engine, _) = open(FIXTURE);
    let set = feed_set(&mut engine, FIXTURE, &[1, 3], set_damage()).remove(0);
    let (first, third) = (single_pull_damage(1), single_pull_damage(3));
    let sum = |key: &str| first[key].as_u64().unwrap() + third[key].as_u64().unwrap();
    assert_eq!(set["durationMs"].as_u64().unwrap(), sum("durationMs"));
    assert_eq!(set["total"].as_u64().unwrap(), sum("total"));
    assert_eq!(
        total_of(&set, FAELAN),
        total_of(&first, FAELAN) + total_of(&third, FAELAN)
    );
    assert!(
        total_of(&third, FAELAN) > 0,
        "Faelan hits Ula'tek in pull 3"
    );
}

#[test]
fn a_set_breakdown_can_keep_player_amounts_by_pull() {
    let log = FIXTURE.replacen("8526,8526,8526,0,nil", "8526,8526,0,0,nil", 1);
    let (mut engine, _) = open(&log);
    for metric in ["damageDone", "healing"] {
        let mut args = json!({"filter": whole_pull(), "metric": metric, "group": "source"});
        let plain = feed_set(
            &mut engine,
            &log,
            &[1, 2, 3],
            json!([{ "command": "breakdown_report", "args": args }]),
        )
        .remove(0);
        assert!(plain.get("playerAmountsByPull").is_none());
        args["includePlayerAmountsByPull"] = json!(true);
        let mut enhanced = feed_set(
            &mut engine,
            &log,
            &[1, 2, 3],
            json!([{ "command": "breakdown_report", "args": args }]),
        )
        .remove(0);
        let by_pull = enhanced
            .as_object_mut()
            .unwrap()
            .remove("playerAmountsByPull")
            .unwrap();
        assert_eq!(enhanced, plain);

        let player_amounts = |part: &Value| {
            part["rows"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|row| {
                    let unit = &row["key"]["unit"];
                    (unit["kind"] == "player")
                        .then(|| (unit["actorId"].to_string(), row["amount"].clone()))
                })
                .collect::<serde_json::Map<String, Value>>()
        };
        assert_eq!(by_pull["2"], json!({}));
        for fight in [1, 3] {
            load(&mut engine, &log, fight);
            args["fightIndex"] = json!(fight);
            let single = call(&engine, "breakdown_report", args.clone());
            assert!(single.get("playerAmountsByPull").is_none());
            // The actor IDs may differ between a standalone report and a set.
            let expected_by_actor = player_amounts(&single);
            let expected = expected_by_actor
                .into_iter()
                .map(|(id, amount)| {
                    let person = single["roster"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|player| player["actorId"].to_string() == id)
                        .unwrap();
                    let set_person = plain["roster"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|player| player["name"] == person["name"])
                        .unwrap();
                    (set_person["actorId"].to_string(), amount)
                })
                .collect::<serde_json::Map<String, Value>>();
            assert_eq!(by_pull[fight.to_string()], Value::Object(expected));
        }
        assert!(!by_pull["1"].as_object().unwrap().is_empty());
    }
}

#[test]
fn a_set_pass_lists_deaths_per_pull() {
    let (mut engine, _) = open(FIXTURE);
    let commands = json!([{ "command": "deaths_report", "args": { "filter": whole_pull() } }]);
    let set = feed_set(&mut engine, FIXTURE, &[1, 3], commands).remove(0);
    let pulls = set["pulls"].as_array().unwrap();
    assert_eq!(pulls.len(), 2);
    for (pull, fight) in pulls.iter().zip([1, 3]) {
        let (mut single, _) = open(FIXTURE);
        load(&mut single, FIXTURE, fight);
        let report = call(
            &single,
            "deaths_report",
            json!({ "fightIndex": fight, "filter": whole_pull() }),
        );
        assert_eq!(pull["deaths"], report["deaths"]);
    }
}

#[test]
fn a_raid_overview_pass_preserves_members_and_death_evidence_across_bosses() {
    let log = FIXTURE.replace(
        "19:20:00.0000  ENCOUNTER_START,3492,\"Ula'tek\"",
        "19:20:00.0000  ENCOUNTER_START,3445,\"A second boss\"",
    );
    let (mut engine, _) = open(&log);
    let output = feed_set(
        &mut engine,
        &log,
        &[1, 3],
        json!([{ "command": "raid_overview", "args": {} }]),
    )
    .remove(0);
    let pulls = output["pulls"].as_array().unwrap();
    assert_eq!(pulls.len(), 2);
    assert_eq!(pulls[0]["fightIndex"], 1);
    assert_eq!(pulls[0]["playerCount"], 2);
    assert_eq!(pulls[0]["deathCount"], 1);
    assert_eq!(pulls[0]["firstDeath"]["playerName"], FAELAN);
    assert_eq!(pulls[0]["deaths"][0]["t"], pulls[0]["firstDeath"]["t"]);
    assert_eq!(pulls[1]["fightIndex"], 3);
    assert_eq!(pulls[1]["playerCount"], 1);
    assert_eq!(pulls[1]["deathCount"], 0);
    assert!(pulls[1]["firstDeath"].is_null());
    assert_eq!(output["members"][0]["player"]["name"], FAELAN);
    assert_eq!(output["members"][0]["player"]["specId"], 62);
    assert!(output["members"][0].get("pulls").is_none());
    assert_eq!(output["members"][0]["deaths"], 1);
    assert_eq!(output["members"][1]["player"]["name"], PYRRIN);
    assert!(output["members"][1].get("pulls").is_none());
    for (pull, fight_index) in pulls.iter().zip([1, 3]) {
        load(&mut engine, &log, fight_index);
        let args = json!({ "fightIndex": fight_index, "filter": whole_pull() });
        assert_eq!(
            pull["damageDone"],
            call(&engine, "damage_done_report", args.clone())["total"]
        );
        assert_eq!(
            pull["healingDone"],
            call(&engine, "healing_report", args)["total"]
        );
    }
    for metric in ["damageDone", "healingDone"] {
        let total: u64 = pulls
            .iter()
            .map(|pull| pull[metric].as_u64().unwrap())
            .sum();
        let credited: u64 = output["members"]
            .as_array()
            .unwrap()
            .iter()
            .map(|member| member[metric].as_u64().unwrap())
            .sum();
        assert_eq!(total, credited, "{metric}");
    }
    assert_camel_case_keys(&output, "raidOverview");
}

#[test]
fn a_player_filter_means_the_same_player_in_every_pull_of_the_set() {
    let (mut engine, _) = open(FIXTURE);
    let set = feed_set(&mut engine, FIXTURE, &[1, 3], set_damage()).remove(0);
    let faelan = actor_id_of(&set, FAELAN);
    let (first, third) = (single_pull_damage(1), single_pull_damage(3));
    assert_ne!(
        faelan,
        actor_id_of(&third, FAELAN),
        "pull 3 alone gives Faelan another id"
    );

    let only_faelan = json!({
        "perspective": "friendly",
        "source": [{ "kind": "player", "actorId": faelan }],
        "target": [],
        "ability": []
    });
    let breakdown = feed_set(
        &mut engine,
        FIXTURE,
        &[1, 3],
        json!([{
            "command": "breakdown_report",
            "args": { "filter": whole_pull(), "scope": only_faelan, "metric": "damageDone", "group": "ability" }
        }]),
    )
    .remove(0);
    assert_eq!(
        breakdown["total"].as_u64().unwrap(),
        total_of(&first, FAELAN) + total_of(&third, FAELAN)
    );
}

#[test]
fn set_pulls_must_come_in_order() {
    let (mut engine, _) = open(FIXTURE);
    engine
        .set_begin(vec![1, 3], &set_damage().to_string())
        .unwrap();
    let (part, start) = part_of(&engine, FIXTURE, 3);
    assert_eq!(
        engine.set_feed(part, start, 3).unwrap_err(),
        "Pull 3 is not the next pull of the set."
    );
    let (part, start) = part_of(&engine, FIXTURE, 1);
    engine.set_feed(part, start, 1).unwrap();
    assert_eq!(
        engine.set_finish().unwrap_err(),
        "The pull set is incomplete."
    );
    assert!(
        engine
            .set_begin(vec![1, 9], &set_damage().to_string())
            .is_err()
    );
    assert_eq!(
        engine.set_finish().unwrap_err(),
        "No pull set is being read.",
        "a failed begin ends the earlier pass"
    );
}

#[test]
fn a_set_pass_unloads_the_pulls_loaded_before() {
    let (mut engine, _) = open(FIXTURE);
    load(&mut engine, FIXTURE, 1);
    feed_set(&mut engine, FIXTURE, &[1, 3], set_damage());
    assert!(!engine.touch_fight(1));
}

#[test]
fn a_player_filter_counts_only_the_pulls_the_player_was_in() {
    let overheal = "8526,8526,8526,0,nil";
    assert!(FIXTURE.contains(overheal));
    let log = FIXTURE.replacen(overheal, "8526,8526,0,0,nil", 1);
    let (mut engine, _) = open(&log);
    let healing = json!([{ "command": "healing_report", "args": { "filter": whole_pull() } }]);
    let set = feed_set(&mut engine, &log, &[1, 3], healing).remove(0);
    let pyrrin_healing = |pyrrin: Value| {
        json!({
            "filter": whole_pull(),
            "scope": {
                "perspective": "friendly",
                "source": [{ "kind": "player", "actorId": pyrrin }],
                "target": [],
                "ability": []
            },
            "metric": "healing",
            "group": "ability"
        })
    };
    let scoped = feed_set(
        &mut engine,
        &log,
        &[1, 3],
        json!([{ "command": "breakdown_report", "args": pyrrin_healing(actor_id_of(&set, PYRRIN)) }]),
    )
    .remove(0);

    load(&mut engine, &log, 1);
    let healing_1 = call(
        &engine,
        "healing_report",
        json!({ "fightIndex": 1, "filter": whole_pull() }),
    );
    let mut args = pyrrin_healing(actor_id_of(&healing_1, PYRRIN));
    args["fightIndex"] = json!(1);
    let first = call(&engine, "breakdown_report", args);
    assert_eq!(first["total"], 8_526);
    assert_eq!(scoped["total"], first["total"]);
}

#[test]
fn a_range_overview_keeps_the_whole_pull_markers_and_names_their_players() {
    // Without COMBATANT_INFO Faelan has no spec, so only his death marker can add him.
    let log: String = FIXTURE
        .lines()
        .filter(|line| !line.contains("COMBATANT_INFO,Player-4101-8E8C0182"))
        .map(|line| format!("{line}\n"))
        .collect();
    let (mut engine, _) = open(&log);
    load(&mut engine, &log, 1);
    let first_second = json!({ "startMs": 0, "endMs": 1000, "attribution": "augmented", "includeOverkill": false });
    let overview = call(
        &engine,
        "quick_overview",
        json!({ "fightIndex": 1, "filter": first_second }),
    );
    assert_eq!(overview["kpis"]["durationMs"], 1_000);
    assert_eq!(
        overview["timeline"]["durationMs"], 60_000,
        "the axis keeps the pull length"
    );
    assert_eq!(overview["deaths"], json!([]), "Faelan dies after the range");
    let markers = overview["timeline"]["markers"]["deaths"]
        .as_array()
        .unwrap();
    assert_eq!(markers.len(), 1);
    assert!(
        overview["players"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["actorId"] == markers[0]["player"] && p["name"] == FAELAN)
    );
}

#[test]
fn comparing_pulls_lists_every_player_of_either_pull_while_both_stay_loaded() {
    let (mut engine, _) = open(FIXTURE);
    load(&mut engine, FIXTURE, 1);
    load(&mut engine, FIXTURE, 3);
    let compare =
        json!({ "fightA": 1, "fightB": 3, "attribution": "augmented", "includeOverkill": false });
    let comparison = call(&engine, "compare_pulls", compare.clone());
    assert_eq!(
        (
            &comparison["a"]["fightIndex"],
            &comparison["b"]["fightIndex"]
        ),
        (&json!(1), &json!(3))
    );
    assert_eq!(
        comparison["a"]["overview"]["deaths"]
            .as_array()
            .unwrap()
            .len(),
        1,
        "Faelan dies in the first pull"
    );

    let row = |name: &str| {
        comparison["players"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["player"]["name"] == name)
            .unwrap()
            .clone()
    };
    let faelan = row(FAELAN);
    assert!((faelan["a"]["dps"].as_f64().unwrap() - 367_019_940.0 / 60.0).abs() < 1e-6);
    assert_eq!(faelan["a"]["deaths"], 1);
    assert!(
        faelan["b"]["dps"].as_f64().unwrap() > 0.0,
        "Faelan hits Ula'tek in pull 3"
    );
    let pyrrin = row(PYRRIN);
    assert!(pyrrin["a"].is_object() && pyrrin["b"].is_null() && pyrrin["dpsDelta"].is_null());

    assert!(engine.touch_fight(1));
    load(&mut engine, FIXTURE, 2);
    assert_eq!(
        call_err(&engine, "compare_pulls", compare),
        "Pull 3 is not loaded.",
        "only the two most recently used pulls stay loaded"
    );
    assert!(!engine.touch_fight(3));
}

#[test]
fn opening_a_mythic_plus_log_lists_the_run_and_its_boss_pulls() {
    let (_, view) = open(MYTHIC_PLUS);
    let rows: Vec<_> = runs_and_boss_pulls(&view)
        .iter()
        .map(|f| {
            (
                f["index"].clone(),
                f["name"].clone(),
                f["outcome"].clone(),
                f["runIndex"].clone(),
            )
        })
        .collect();
    assert_eq!(
        rows,
        [
            (
                json!(1),
                json!("Priory of the Sacred Flame"),
                json!("kill"),
                Value::Null
            ),
            (json!(3), json!("Captain Dailcry"), json!("kill"), json!(1)),
            (json!(5), json!("Baron Braunpyke"), json!("wipe"), json!(1)),
            (json!(6), json!("Baron Braunpyke"), json!("kill"), json!(1)),
        ]
    );
    let run = &view["fights"][0];
    assert_eq!(
        run["run"],
        json!({
            "key": {
                "challengeModeId": 499,
                "keystoneLevel": 12,
                "affixIds": [10, 147, 9],
                "totalTimeMs": 600_000,
                "bosses": null,
                "timer": null,
            },
            "instanceId": 2649,
            "killedBosses": 2,
            "running": false,
            "provisional": false,
        })
    );
    assert_eq!(
        (
            &run["durationMs"],
            &run["playerCount"],
            &run["bossHpPercent"]
        ),
        (&json!(600_000), &json!(2), &Value::Null)
    );
    assert_eq!(view["fights"][1]["run"], Value::Null);
    assert_eq!(view["fights"][1]["difficultyLabel"], "Mythic+");
    assert_eq!(view["zone"], "Priory of the Sacred Flame");
}

/// A Blackrock Depths visit: a trash pack, then High Interrogator Gerstahn killed.
const DUNGEON_VISIT: &str = "11/17/2026 20:00:00.0000  ZONE_CHANGE,230,\"Blackrock Depths\",1
11/17/2026 20:00:10.0000  SPELL_DAMAGE,Player-6949-0066C9DA,\"Ravel-Ashwood-Normal-EU\",0x511,0x80000000,Creature-0-5250-230-110435-8901-000016ABCD,\"Anvilrage Guardsman\",0xa48,0x80000000,44425,\"Arcane Barrage\",0x40,Creature-0-5250-230-110435-8901-000016ABCD,0000000000000000,1000,50000000,0,0,0,0,0,0,1,0,0,0,1590.00,-3.00,2308,1.0000,80,100,100,-1,64,0,0,0,nil,nil,nil,ST
11/17/2026 20:00:12.0000  UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,Creature-0-5250-230-110435-8901-000016ABCD,\"Anvilrage Guardsman\",0xa48,0x80000000,0
11/17/2026 20:00:30.0000  ENCOUNTER_START,227,\"High Interrogator Gerstahn\",1,5,230
11/17/2026 20:00:40.0000  ENCOUNTER_END,227,\"High Interrogator Gerstahn\",1,5,1,10000
11/17/2026 20:00:45.0000  ZONE_CHANGE,230,\"Blackrock Depths\",1
";

#[test]
fn a_refresh_inside_a_dungeon_marks_the_run_running() {
    let (mut engine, _) = open("");
    engine.index_feed(DUNGEON_VISIT.as_bytes());
    let view: Value = serde_json::from_str(&engine.refresh_index(
        "log-1",
        "WoWCombatLog-111726_200000.txt",
        DUNGEON_VISIT.len() as u64,
        true,
    ))
    .unwrap();
    let run = &view["fights"][0];
    assert_eq!(
        (&run["outcome"], &run["run"]),
        (
            &json!("incomplete"),
            &json!({ "key": null, "instanceId": 230, "killedBosses": 1, "running": true, "provisional": true })
        )
    );
}

/// Priory: three bosses, 1950/1560/1170 s.
fn with_dungeons() -> Engine {
    let table = DungeonTable::from_csv(
        include_bytes!("../../openlogs-gamedata/tests/fixtures/MapChallengeMode.csv"),
        include_bytes!("../../openlogs-gamedata/tests/fixtures/DungeonEncounter.csv"),
    )
    .unwrap();
    let mut engine = Engine::default();
    engine.set_dungeons(&table.to_json()).unwrap();
    engine
}

/// `MYTHIC_PLUS` with Prioress Murrpray killed before the run's end, which logs `total_ms`.
fn every_boss_killed(total_ms: u64) -> String {
    MYTHIC_PLUS
        .lines()
        .flat_map(|line| {
            if line.contains("CHALLENGE_MODE_END") {
                vec![
                    "10/8/2026 20:09:00.0000  ENCOUNTER_START,2848,\"Prioress Murrpray\",8,5,2649"
                        .to_string(),
                    "10/8/2026 20:09:50.0000  ENCOUNTER_END,2848,\"Prioress Murrpray\",8,5,1,50000"
                        .to_string(),
                    format!("10/8/2026 20:10:00.0000  CHALLENGE_MODE_END,2649,1,12,{total_ms}"),
                ]
            } else {
                vec![line.to_string()]
            }
        })
        .map(|line| line + "\n")
        .collect()
}

#[test]
fn dungeon_data_decides_the_result_of_a_run() {
    let (_, view) = open_with(with_dungeons(), MYTHIC_PLUS);
    let run = &view["fights"][0];
    assert_eq!(run["outcome"], "wipe", "Prioress Murrpray lives");
    assert_eq!(
        run["run"]["key"]["bosses"],
        json!({ "killed": 2, "total": 3 })
    );
    assert_eq!(run["run"]["key"]["timer"], Value::Null);
    let outcomes: Vec<_> = runs_and_boss_pulls(&view)[1..]
        .iter()
        .map(|f| f["outcome"].clone())
        .collect();
    assert_eq!(
        outcomes,
        [json!("kill"), json!("wipe"), json!("kill")],
        "boss pulls keep their outcome"
    );

    for (total_ms, timer) in [
        (600_000, json!({ "kind": "inTime", "upgrades": 3 })),
        (2_000_000, json!({ "kind": "overTime" })),
    ] {
        let (_, view) = open_with(with_dungeons(), &every_boss_killed(total_ms));
        assert_eq!(view["fights"][0]["outcome"], "kill");
        assert_eq!(
            view["fights"][0]["run"]["key"]["bosses"],
            json!({ "killed": 3, "total": 3 })
        );
        assert_eq!(
            view["fights"][0]["run"]["key"]["timer"], timer,
            "{total_ms} ms"
        );
    }
}

#[test]
fn a_run_opens_like_a_pull_with_boss_phases_and_no_boss_hp() {
    let (mut engine, _) = open(MYTHIC_PLUS);
    load(&mut engine, MYTHIC_PLUS, 1);
    let run = call(
        &engine,
        "quick_overview",
        json!({ "fightIndex": 1, "filter": null }),
    );
    let kpis = &run["kpis"];
    assert_eq!(
        (&kpis["players"], &kpis["durationMs"], &kpis["deaths"]),
        (&json!(2), &json!(600_000), &json!(1))
    );
    assert!(
        run["timeline"]["bossHp"]
            .as_array()
            .unwrap()
            .iter()
            .all(Value::is_null)
    );
    assert_eq!(run["timeline"]["markers"]["bossCasts"], json!([]));
    let phases = run["timeline"]["phases"].as_array().unwrap();
    assert_eq!(phases.len(), 7);
    assert_eq!(
        phases[0],
        json!({ "kind": "trash", "number": 1, "startMs": 0, "endMs": 60_000, "name": null })
    );
    assert_eq!(
        (&phases[1]["kind"], &phases[1]["name"]),
        (&json!("boss"), &json!("Captain Dailcry"))
    );

    let damage = |filter: Value| {
        call(
            &engine,
            "damage_done_report",
            json!({ "fightIndex": 1, "filter": filter }),
        )["total"]
            .clone()
    };
    assert_eq!(
        damage(whole_pull()),
        610_000_000,
        "trash and boss damage of the whole run"
    );
    let second_baron = json!({ "startMs": 360000, "endMs": 420000, "attribution": "augmented", "includeOverkill": false });
    assert_eq!(damage(second_baron), 400_000_000);

    load(&mut engine, MYTHIC_PLUS, 3);
    let pull = call(
        &engine,
        "quick_overview",
        json!({ "fightIndex": 3, "filter": null }),
    );
    assert!(
        pull["timeline"]["bossHp"]
            .as_array()
            .unwrap()
            .iter()
            .any(|hp| !hp.is_null()),
        "a boss pull of the run keeps its boss HP"
    );
}

/// The class each named player of the open-world log's combat pull takes from their casts.
fn classes_from_casts(engine: Engine, log: &str, [ravel, brakk]: [&str; 2]) -> (Value, Value) {
    let (mut engine, view) = open_with(engine, log);
    let pull = view["fights"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| !f["combat"].is_null())
        .unwrap()["index"]
        .as_u64()
        .unwrap() as u32;
    load(&mut engine, log, pull);
    let report = call(
        &engine,
        "damage_done_report",
        json!({ "fightIndex": pull, "filter": whole_pull() }),
    );
    let class_of = |name: &str| {
        report["roster"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["name"] == name)
            .unwrap()["classId"]
            .clone()
    };
    (class_of(ravel), class_of(brakk))
}

#[test]
fn a_log_reads_the_spell_classes_of_its_own_game() {
    const FOREVER: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    let retail = FOREVER.replacen("PROJECT_ID,18", "PROJECT_ID,1", 1);
    let rogue_and_warrior = r#"{"classSpells":[100,1657],"crowdControl":[],"families":[4,8]}"#;
    let warrior_and_rogue = r#"{"classSpells":[100,1657],"crowdControl":[],"families":[8,4]}"#;
    let engine = |retail_table: &str, forever_table: &str| {
        let mut engine = Engine::default();
        engine
            .set_spell_classes(DataGame::Retail, retail_table)
            .unwrap();
        engine
            .set_spell_classes(DataGame::Forever, forever_table)
            .unwrap();
        engine
    };

    assert_eq!(
        classes_from_casts(
            engine(warrior_and_rogue, rogue_and_warrior),
            FOREVER,
            ["Ravel Ashwood", "Brakk Thornfield"]
        ),
        (json!(4), json!(1))
    );
    assert_eq!(
        classes_from_casts(
            engine(rogue_and_warrior, warrior_and_rogue),
            &retail,
            ["Ravel", "Brakk"]
        ),
        (json!(4), json!(1))
    );
}

#[test]
fn a_forever_player_shows_the_tree_of_their_talents() {
    const OPEN_WORLD: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    let header_end = OPEN_WORLD.find('\n').unwrap() + 1;
    let log = format!(
        "{}11/5/2026 02:45:20.8301  COMBATANT_INFO,Player-6949-0066C9DA,0,118,217,173,35,63,0,0,0,56,56,56,0,0,0,0,0,0,0,0,0,0,1372,1488,[(1,1,5),(1,2,30),(2,1,16)],(0,0,0,0),[],[],0,0,0,0\n{}",
        &OPEN_WORLD[..header_end],
        &OPEN_WORLD[header_end..]
    );
    let mut engine = Engine::default();
    engine
        .set_talent_trees(
            DataGame::Forever,
            r#"{"trees":[{"id":181,"classId":4,"name":"Combat","icon":"ability_backstab"},{"id":182,"classId":4,"name":"Assassination","icon":"ability_rogue_eviscerate"}],"nodes":[[1,181],[2,182]],"specClasses":[[1488,4]]}"#,
        )
        .unwrap();
    let (mut engine, view) = open_with(engine, &log);
    let pull = view["fights"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| !f["combat"].is_null())
        .unwrap()["index"]
        .as_u64()
        .unwrap() as u32;
    load(&mut engine, &log, pull);
    let report = call(
        &engine,
        "damage_done_report",
        json!({ "fightIndex": pull, "filter": whole_pull() }),
    );
    let ravel = report["roster"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["name"] == "Ravel Ashwood")
        .unwrap();

    assert_eq!(
        (
            &ravel["classId"],
            &ravel["specName"],
            &ravel["specIcon"],
            &ravel["role"]
        ),
        (
            &json!(4),
            &json!("Combat Rogue"),
            &json!("ability_backstab"),
            &json!("damage")
        )
    );
}

#[test]
fn players_without_a_spec_take_the_class_of_their_casts() {
    const OPEN_WORLD: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    let mut engine = Engine::default();
    let charge_and_sinister_strike =
        r#"{"classSpells":[100,1657],"crowdControl":[],"families":[4,8]}"#;
    engine
        .set_spell_classes(DataGame::Forever, charge_and_sinister_strike)
        .unwrap();
    let (mut engine, view) = open_with(engine, OPEN_WORLD);
    let pull = view["fights"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| !f["combat"].is_null())
        .unwrap()["index"]
        .as_u64()
        .unwrap() as u32;
    let class_of = |report: &Value, name: &str| {
        report["roster"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["name"] == name)
            .unwrap()["classId"]
            .clone()
    };

    load(&mut engine, OPEN_WORLD, pull);
    let single = call(
        &engine,
        "damage_done_report",
        json!({ "fightIndex": pull, "filter": whole_pull() }),
    );
    let set = feed_set(&mut engine, OPEN_WORLD, &[pull], set_damage()).remove(0);

    for report in [single, set] {
        assert_eq!(class_of(&report, "Ravel Ashwood"), 4);
        assert_eq!(class_of(&report, "Brakk Thornfield"), 1);
    }
}

#[test]
fn opening_a_forever_open_world_log_lists_its_combat_pull() {
    const OPEN_WORLD: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    let (mut engine, view) = open(OPEN_WORLD);
    let rows: Vec<_> = view["fights"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|f| !f["combat"].is_null())
        .collect();
    assert_eq!(rows.len(), 1);
    let row = rows[0];
    assert_eq!(row["combat"], json!({ "enemyCount": 1 }));
    assert_eq!(row["outcome"], "kill");
    assert!(row["playerCount"].as_u64().unwrap() >= 1);

    let pull = row["index"].as_u64().unwrap() as u32;
    load(&mut engine, OPEN_WORLD, pull);
    let report = call(
        &engine,
        "damage_done_report",
        json!({ "fightIndex": pull, "filter": whole_pull() }),
    );
    assert!(report["total"].as_u64().unwrap() > 0);
}

#[test]
fn a_log_view_names_the_game_data_its_game_reads() {
    const OPEN_WORLD: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    assert_eq!(open(OPEN_WORLD).1["dataGame"], "forever");
    assert_eq!(open(FIXTURE).1["dataGame"], "retail");
}

#[test]
fn a_forever_log_names_its_players_in_full() {
    const OPEN_WORLD: &str =
        include_str!("../../openlogs-index/tests/fixtures/forever_open_world.txt");
    let (mut engine, view) = open(OPEN_WORLD);
    let pull = view["fights"][0]["index"].as_u64().unwrap() as u32;
    load(&mut engine, OPEN_WORLD, pull);
    let scope = json!({ "perspective": "friendly", "source": [], "target": [], "ability": [] });
    let breakdown = call(
        &engine,
        "breakdown_report",
        json!({ "fightIndex": pull, "filter": whole_pull(), "scope": scope, "metric": "damageDone", "group": "source" }),
    );
    let names: Vec<_> = breakdown["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Ravel Ashwood"), "{names:?}");
}

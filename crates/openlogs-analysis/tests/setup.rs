use openlogs_analysis::{ActorId, Fight, GearItem, load_fight, note_roster_setups};
use openlogs_index::{FightSummary, index_bytes};
use openlogs_parser::Timestamp;

const FAELAN: &str = "Player-4101-8E8C0182";
const MYTHIC_PLUS: &str = include_str!("../../openlogs-index/tests/fixtures/mythic_plus.txt");
const FIXTURE_GEAR: &str = "[(249976,330,(),(7364,0),())]";
const KEY_START: &str = "10/8/2026 20:00:00.0000";
const FIRST_BOSS: &str = "10/8/2026 20:01:00.0000";
const SECOND_BOSS: &str = "10/8/2026 20:04:00.0000";
const TRASH_AFTER_FIRST_BOSS: &str = "10/8/2026 20:03:00.0000";

fn with_gear(gear_by_time: &[(&str, &str)]) -> String {
    MYTHIC_PLUS
        .lines()
        .map(|line| {
            let changed = gear_by_time
                .iter()
                .find(|(at, _)| line.starts_with(&format!("{at}  COMBATANT_INFO,{FAELAN},")));
            match changed {
                Some((_, gear)) => line.replace(FIXTURE_GEAR, gear),
                None => line.to_string(),
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn ts(text: &str) -> Timestamp {
    Timestamp::parse(text).unwrap()
}

fn loaded(log: &str, pick: impl Fn(&FightSummary) -> bool) -> (Fight, ActorId) {
    let index = index_bytes(log.as_bytes());
    let summary = index.fights.iter().find(|f| pick(f)).expect("fight exists");
    let mut fight = load_fight(log.as_bytes(), summary);
    note_roster_setups(&mut fight, summary, &index);
    let id = fight.actors.id(FAELAN).expect("Faelan is in the fight");
    (fight, id)
}

fn plain_item(item_id: u32, enchants: [u32; 3]) -> GearItem {
    GearItem {
        position: 0,
        item_id,
        item_level: 300,
        enchants,
        bonus_ids: Vec::new(),
        gems: Vec::new(),
    }
}

#[test]
fn boss_pull_setup_is_its_own_snapshot() {
    let log = with_gear(&[(SECOND_BOSS, "[(1001,300,(0,7001),(),())]")]);
    let (fight, id) = loaded(&log, |f| f.start == ts(SECOND_BOSS) && !f.is_combat());
    let setup = &fight.setups[&id];
    assert_eq!(setup.logged_ms, 0);
    assert_eq!(setup.gear, [plain_item(1001, [0, 7001, 0])]);
}

#[test]
fn preparation_uses_only_fresh_opening_combatant_lines_in_both_games() {
    let record = MYTHIC_PLUS
        .lines()
        .find(|line| line.starts_with(&format!("{SECOND_BOSS}  COMBATANT_INFO,{FAELAN},")))
        .unwrap();
    for log in [
        MYTHIC_PLUS.to_string(),
        MYTHIC_PLUS.replace(
            "BUILD_VERSION,12.1.0,PROJECT_ID,1",
            "BUILD_VERSION,1.60.1,PROJECT_ID,18",
        ),
    ] {
        let early = log.replace(
            record,
            &record.replacen(SECOND_BOSS, "10/8/2026 20:04:00.0700", 1),
        );
        let (fight, id) = loaded(&early, |f| f.start == ts(SECOND_BOSS) && !f.is_combat());
        let prep = fight.setups[&id].preparation.as_ref().unwrap();
        assert_eq!(prep.at_ms, 70);
        assert!(
            prep.aura_ids
                .as_ref()
                .is_some_and(|ids| ids.contains(&1126))
        );
        let aura = prep
            .auras
            .as_ref()
            .unwrap()
            .iter()
            .find(|aura| aura.spell_id == 1126)
            .unwrap();
        assert!(aura.caster_guid.starts_with("Player-"));
        assert_eq!(aura.stacks, 1);
        let late = early.replace(
            "20:04:00.0700  COMBATANT_INFO",
            "20:04:00.3500  COMBATANT_INFO",
        );
        let (fight, id) = loaded(&late, |f| f.start == ts(SECOND_BOSS) && !f.is_combat());
        assert!(fight.setups[&id].preparation.is_none());
    }
}

#[test]
fn run_setup_is_the_key_start_snapshot() {
    let log = with_gear(&[
        (KEY_START, "[(1001,300,(),(),())]"),
        (SECOND_BOSS, "[(1002,300,(),(),())]"),
    ]);
    let (run, run_id) = loaded(&log, FightSummary::is_run);
    let (boss, boss_id) = loaded(&log, |f| f.start == ts(SECOND_BOSS) && !f.is_combat());
    assert_eq!(run.setups[&run_id].gear, [plain_item(1001, [0, 0, 0])]);
    assert_eq!(boss.setups[&boss_id].gear, [plain_item(1002, [0, 0, 0])]);
}

#[test]
fn combat_pull_setup_comes_from_the_index() {
    let log = with_gear(&[(FIRST_BOSS, "[(1003,300,(),(6652,13696,12854),())]")]);
    let (fight, id) = loaded(&log, |f| {
        f.is_combat() && f.start == ts(TRASH_AFTER_FIRST_BOSS)
    });
    let setup = &fight.setups[&id];
    assert!(setup.logged_ms < 0);
    assert_eq!(setup.logged_at, ts(FIRST_BOSS));
    assert!(setup.preparation.is_none());
    assert_eq!(
        setup.gear,
        [GearItem {
            bonus_ids: vec![6652, 13696, 12854],
            ..plain_item(1003, [0, 0, 0])
        }]
    );
}

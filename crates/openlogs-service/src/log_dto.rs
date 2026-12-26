use std::collections::BTreeMap;

use openlogs_analysis::{BossProgress, run_result};
use openlogs_gamedata::{DungeonTable, KeyTimer};
use openlogs_index::{
    BlackrockSpireWing, DataGame, FightSummary, ForeverRaid, GameFlavor, LogIndex, Outcome,
    difficulty_label_for,
};
use openlogs_parser::Timestamp;
use serde::Serialize;

/// JSON shapes mirrored by `ui/src/api/types.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum OutcomeDto {
    Kill,
    Wipe,
    Incomplete,
    Ended,
}

impl From<Outcome> for OutcomeDto {
    fn from(outcome: Outcome) -> Self {
        match outcome {
            Outcome::Kill => Self::Kill,
            Outcome::Wipe => Self::Wipe,
            Outcome::Ended => Self::Ended,
            Outcome::Incomplete => Self::Incomplete,
        }
    }
}

/// Bosses of the dungeon killed in a run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct BossProgressDto {
    pub killed: u32,
    pub total: u32,
}

impl From<BossProgress> for BossProgressDto {
    fn from(progress: BossProgress) -> Self {
        Self {
            killed: progress.killed,
            total: progress.total,
        }
    }
}

/// A completed key against its time limits: `{ "kind": "inTime", "upgrades": 2 }` or
/// `{ "kind": "overTime" }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TimerDto {
    InTime { upgrades: u32 },
    OverTime,
}

impl From<KeyTimer> for TimerDto {
    fn from(timer: KeyTimer) -> Self {
        match timer {
            KeyTimer::InTime { upgrades } => Self::InTime { upgrades },
            KeyTimer::OverTime => Self::OverTime,
        }
    }
}

/// The game a log comes from: `{ "kind": "retail" }`, `{ "kind": "forever" }` or
/// `{ "kind": "other", "projectId": 7 }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GameDto {
    Retail,
    ClassicEra,
    Forever,
    Titan,
    Pandaria,
    Other { project_id: u32 },
}

impl From<GameFlavor> for GameDto {
    fn from(flavor: GameFlavor) -> Self {
        match flavor {
            GameFlavor::Retail => Self::Retail,
            GameFlavor::ClassicEra => Self::ClassicEra,
            GameFlavor::Forever => Self::Forever,
            GameFlavor::Titan => Self::Titan,
            GameFlavor::Pandaria => Self::Pandaria,
            GameFlavor::Other(project_id) => Self::Other { project_id },
        }
    }
}

/// A run row: a Mythic+ key or a dungeon visit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunDto {
    /// Set for a Mythic+ run.
    pub key: Option<KeyDto>,
    pub instance_id: u32,
    /// Recommended group finder size, independent of the observed roster.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_size: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blackrock_spire_wing: Option<BlackrockSpireWing>,
    /// Bosses with a killed boss pull in the run, each counted once.
    pub killed_bosses: u32,
    /// The log is still being written inside the run, so the row changes as it grows.
    pub running: bool,
    /// A later line may still change the row: the run is running, or was left and a later
    /// visit may continue it.
    pub provisional: bool,
}

/// Key details of a Mythic+ run row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyDto {
    pub challenge_mode_id: u32,
    pub keystone_level: u32,
    /// Raw IDs until curated affix names exist.
    pub affix_ids: Vec<u32>,
    /// From `CHALLENGE_MODE_END`; `None` for incomplete runs.
    pub total_time_ms: Option<u64>,
    /// Bosses of the dungeon killed in the run; `None` without the dungeon's boss list.
    pub bosses: Option<BossProgressDto>,
    /// Only for a run the boss list shows completed, with a logged time.
    pub timer: Option<TimerDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CombatDto {
    /// Enemies fought, the one the row is named after included.
    pub enemy_count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForeverRaidDto {
    pub kind: ForeverRaid,
    pub group_size: u32,
    pub encounter_count: u32,
}

/// A boss pull, a combat pull or a whole run; all open the same way by `index`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FightRow {
    pub index: u32,
    pub encounter_id: u32,
    /// Map ID of the instance, or 0 when unknown.
    pub instance_id: u32,
    /// Group size from the log, or 0 when unknown.
    pub group_size: u32,
    pub name: String,
    pub difficulty: u32,
    pub difficulty_label: Option<String>,
    pub outcome: OutcomeDto,
    pub duration_ms: u64,
    pub boss_hp_percent: Option<f32>,
    pub player_count: u32,
    pub start_unix_ms: i64,
    pub zone: Option<String>,
    /// Set when the row is a whole run; its pulls are rows of their own.
    pub run: Option<RunDto>,
    /// `index` of the run this boss or combat pull belongs to.
    pub run_index: Option<u32>,
    /// Set when the row is a combat pull; `None` for boss pulls and runs.
    pub combat: Option<CombatDto>,
    /// Present for the first three Forever raid instances.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raid: Option<ForeverRaidDto>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogView {
    /// Identifies the log across sessions: its file name.
    pub id: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub cache_hit: bool,
    pub log_version: Option<u32>,
    pub build: Option<String>,
    pub game: Option<GameDto>,
    /// The game data the log's game reads.
    pub data_game: DataGame,
    pub advanced_logging: bool,
    pub broken_lines: u64,
    pub broken_by_event: BTreeMap<String, u64>,
    pub warnings: Vec<String>,
    pub zone: Option<String>,
    pub start_unix_ms: Option<i64>,
    pub fights: Vec<FightRow>,
}

/// Zone-less log wall-clock time as Unix milliseconds (the UI formats it as UTC).
pub fn unix_ms(timestamp: Timestamp) -> i64 {
    timestamp.0.div_euclid(1_000)
}

/// A row of the pull list. A key's result comes from the dungeon data when `dungeons`
/// knows its boss list, otherwise from the index.
pub fn fight_row(
    fight: &FightSummary,
    index: &LogIndex,
    dungeons: Option<&DungeonTable>,
) -> FightRow {
    let result = run_result(fight, &index.fights, dungeons);
    let provisional = index.provisional.contains(&fight.index);
    let forever = index.flavor == Some(GameFlavor::Forever);
    FightRow {
        index: fight.index,
        encounter_id: fight.encounter_id,
        instance_id: fight.instance_id,
        group_size: fight.group_size,
        name: fight.name.clone(),
        difficulty: fight.difficulty,
        difficulty_label: difficulty_label_for(index.flavor, fight.difficulty).map(str::to_string),
        outcome: result.outcome.into(),
        duration_ms: fight.duration_ms,
        boss_hp_percent: fight.boss_hp_percent,
        player_count: fight.roster.len() as u32,
        start_unix_ms: unix_ms(fight.start),
        zone: fight.zone.clone(),
        run: fight.is_run().then(|| RunDto {
            key: fight.keystone().map(|challenge| KeyDto {
                challenge_mode_id: challenge.challenge_mode_id,
                keystone_level: challenge.keystone_level,
                affix_ids: challenge.affix_ids.clone(),
                total_time_ms: challenge.total_time_ms,
                bosses: result.bosses.map(Into::into),
                timer: result.timer.map(Into::into),
            }),
            instance_id: fight.instance_id,
            group_size: forever
                .then(|| fight.forever_dungeon_group_size())
                .flatten(),
            blackrock_spire_wing: forever.then(|| fight.blackrock_spire_wing()).flatten(),
            killed_bosses: result.killed_bosses,
            running: provisional && fight.outcome == Outcome::Incomplete,
            provisional,
        }),
        run_index: fight.run_index,
        combat: fight.combat.as_ref().map(|combat| CombatDto {
            enemy_count: combat.enemy_count,
        }),
        raid: fight.forever_raid(index.flavor).map(|kind| ForeverRaidDto {
            kind,
            group_size: kind.group_size(),
            encounter_count: kind.encounter_count(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use openlogs_index::index_bytes;
    use serde_json::json;

    #[test]
    fn fight_rows_serialize_logged_instance_and_group_size() {
        let log = "12/10/2026 18:29:37.5558  COMBAT_LOG_VERSION,9,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,3.80.2,PROJECT_ID,11\n\
                   12/10/2026 18:43:07.2298  ZONE_CHANGE,603,\"奥杜尔\",244\n\
                   12/10/2026 18:45:43.5278  ENCOUNTER_START,744,\"烈焰巨兽\",244,25,603,11\n\
                   12/10/2026 18:47:06.0848  ENCOUNTER_END,744,\"烈焰巨兽\",244,25,1\n";
        let index = index_bytes(log.as_bytes());
        let view = log_view("raid", "raid.txt", log.len() as u64, false, &index, None);
        let row = serde_json::to_value(&view.fights[0]).unwrap();
        assert_eq!(row["instanceId"], json!(603));
        assert_eq!(row["groupSize"], json!(25));
        assert_eq!(row["playerCount"], json!(0));
        assert!(row["run"].is_null());
        assert!(row.get("raid").is_none());
    }

    #[test]
    fn fight_rows_serialize_zero_when_instance_and_group_size_are_unknown() {
        let log = "12/10/2026 18:29:37.5558  COMBAT_LOG_VERSION,9,ADVANCED_LOG_ENABLED,1,BUILD_VERSION,3.80.2,PROJECT_ID,11\n\
                   12/10/2026 18:45:43.5278  ENCOUNTER_START,744,\"烈焰巨兽\",244,0\n";
        let index = index_bytes(log.as_bytes());
        let view = log_view("raid", "raid.txt", log.len() as u64, false, &index, None);
        let row = serde_json::to_value(&view.fights[0]).unwrap();
        assert_eq!(row["instanceId"], json!(0));
        assert_eq!(row["groupSize"], json!(0));
    }
}

pub const NOT_A_LOG_WARNING: &str = "This file does not look like a WoW combat log.";

pub fn log_view(
    id: &str,
    file_name: &str,
    size_bytes: u64,
    cache_hit: bool,
    index: &LogIndex,
    dungeons: Option<&DungeonTable>,
) -> LogView {
    let mut warnings = index.warnings.clone();
    if index.log_version.is_none() && index.flavor.is_none() {
        warnings.push(NOT_A_LOG_WARNING.to_string());
    }
    let first = index.fights.first();
    LogView {
        id: id.to_string(),
        file_name: file_name.to_string(),
        size_bytes,
        cache_hit,
        log_version: index.log_version,
        build: index.build.clone(),
        game: index.flavor.map(Into::into),
        data_game: DataGame::of(index.flavor),
        advanced_logging: index.advanced_logging,
        broken_lines: index.broken_lines,
        broken_by_event: index.broken_by_event.clone(),
        warnings,
        zone: first.and_then(|fight| fight.zone.clone()),
        start_unix_ms: first.map(|fight| unix_ms(fight.start)),
        fights: index
            .fights
            .iter()
            .map(|fight| fight_row(fight, index, dungeons))
            .collect(),
    }
}

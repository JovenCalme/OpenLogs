use crate::combat::parse_combat;
use crate::event::{
    ChallengeModeEnd, ChallengeModeStart, CombatantInfo, CombatantStats, EncounterEnd,
    EncounterStart, Event, LogLine,
};
use crate::fields::Fields;
use crate::tokenize::{split_fields, split_line};
use crate::{ParseError, Timestamp};

const COMBATANT_GEAR_FIELD: usize = 28;
const V9_COMBATANT_GEAR_FIELD: usize = 27;

/// Parses one log line without its line terminator. `fields` is scratch space that callers
/// reuse across lines to avoid allocations.
pub fn parse_line<'a>(line: &'a str, fields: &mut Vec<&'a str>) -> Result<LogLine<'a>, ParseError> {
    parse_line_with_version(line, fields, None)
}

/// Parses using the version from the file's COMBAT_LOG_VERSION header. In particular,
/// Titan Reforge logs version 9, whose advanced snapshots are one field shorter.
pub fn parse_line_with_version<'a>(
    line: &'a str,
    fields: &mut Vec<&'a str>,
    version: Option<u32>,
) -> Result<LogLine<'a>, ParseError> {
    let (timestamp, body) = split_line(line)?;
    let timestamp = Timestamp::parse(timestamp)?;
    split_fields(body, fields);
    let event = parse_event(&Fields::new(fields), version == Some(9))?;
    Ok(LogLine { timestamp, event })
}

/// [`parse_line`] with its own scratch buffer, for tests and one-off lines.
pub fn parse(line: &str) -> Result<LogLine<'_>, ParseError> {
    parse_line(line, &mut Vec::new())
}

/// A current-format `COMBATANT_INFO` line through its gear field. The index uses the shortened
/// line for loadout backfill only, without carrying initial auras from an earlier encounter.
pub fn combatant_info_through_gear(line: &str) -> &str {
    let Ok((_, body)) = split_line(line) else {
        return line;
    };
    let mut fields = Vec::new();
    split_fields(body, &mut fields);
    match fields.get(COMBATANT_GEAR_FIELD) {
        Some(gear) => &line[..gear.as_ptr() as usize - line.as_ptr() as usize + gear.len()],
        None => line,
    }
}

/// Reads only the timestamp and the event name, for callers that skip most lines.
pub fn parse_header(line: &str) -> Result<(Timestamp, &str), ParseError> {
    let (timestamp, body) = split_line(line)?;
    let name = body.split_once(',').map_or(body, |(name, _)| name);
    Ok((Timestamp::parse(timestamp)?, name))
}

fn parse_event<'a>(f: &Fields<'_, 'a>, legacy: bool) -> Result<Event<'a>, ParseError> {
    Ok(match f.name {
        "COMBAT_LOG_VERSION" => Event::CombatLogVersion {
            version: f.num(1)?,
            advanced: f.flag(3)?,
            build: f.str(5)?,
            // Lenient: an odd project must not make the whole log unreadable.
            project_id: f.get(7).and_then(|id| id.parse().ok()),
        },
        "ZONE_CHANGE" => Event::ZoneChange {
            zone_id: f.num(1)?,
            name: f.str(2)?,
            difficulty: f.num(3)?,
        },
        "MAP_CHANGE" => Event::MapChange {
            ui_map_id: f.num(1)?,
            name: f.str(2)?,
            max_x: f.num(3)?,
            min_x: f.num(4)?,
            max_y: f.num(5)?,
            min_y: f.num(6)?,
        },
        "WORLD_MARKER_PLACED" => Event::WorldMarkerPlaced {
            instance_id: f.num(1)?,
            marker: f.num(2)?,
            x: f.num(3)?,
            y: f.num(4)?,
        },
        "WORLD_MARKER_REMOVED" if f.len() == 3 => Event::WorldMarkerRemoved {
            instance_id: Some(f.num(1)?),
            marker: f.num(2)?,
        },
        "WORLD_MARKER_REMOVED" => Event::WorldMarkerRemoved {
            instance_id: None,
            marker: f.num(1)?,
        },
        "ENCOUNTER_START" => Event::EncounterStart(EncounterStart {
            encounter_id: f.num(1)?,
            name: f.str(2)?,
            difficulty: f.num(3)?,
            group_size: f.num(4)?,
            // Some Classic clients omit the map ID. The index can use ZONE_CHANGE.
            instance_id: if f.len() == 5 { 0 } else { f.num(5)? },
            project_id: f.get(6).and_then(|id| id.parse().ok()),
        }),
        "ENCOUNTER_END" => Event::EncounterEnd(EncounterEnd {
            encounter_id: f.num(1)?,
            name: f.str(2)?,
            difficulty: f.num(3)?,
            group_size: f.num(4)?,
            success: f.flag(5)?,
            // Some Classic clients only record the result, leaving the duration to the timestamps.
            duration_ms: if f.len() == 6 { 0 } else { f.num(6)? },
        }),
        "CHALLENGE_MODE_START" => Event::ChallengeModeStart(ChallengeModeStart {
            zone_name: f.str(1)?,
            instance_id: f.num(2)?,
            challenge_mode_id: f.num(3)?,
            keystone_level: f.num(4)?,
            affixes: f.get(5).unwrap_or(""),
        }),
        "CHALLENGE_MODE_END" => Event::ChallengeModeEnd(ChallengeModeEnd {
            instance_id: f.num(1)?,
            success: f.flag(2)?,
            keystone_level: f.num(3)?,
            // Whole milliseconds in the format we know; a fractional value still reads.
            total_time_ms: f.num::<f64>(4)?.max(0.0).round() as u64,
        }),
        "COMBATANT_INFO" => {
            // In v9 the talent points and the following tuple precede gear directly.
            let gear_field = if legacy {
                V9_COMBATANT_GEAR_FIELD
            } else {
                COMBATANT_GEAR_FIELD
            };
            let specialization = f.str(25)?;
            Event::CombatantInfo(CombatantInfo {
                guid: f.str(1)?,
                faction: f.num(2)?,
                // Some Classic builds log a talent tuple where Retail logs a spec ID.
                spec_id: if specialization.starts_with('(') {
                    0
                } else {
                    f.num(25)?
                },
                talent_points: talent_points(specialization),
                talents: f.str(26).unwrap_or(""),
                stats: combatant_stats(f),
                gear: f.str(gear_field).unwrap_or(""),
                initial_auras: f.get(gear_field + 1),
            })
        }
        name => match parse_combat(f, legacy)? {
            Some(event) => Event::Combat(event),
            None => Event::Unhandled { name },
        },
    })
}

fn talent_points(specialization: &str) -> Option<[u8; 3]> {
    let mut trees = specialization
        .strip_prefix('(')?
        .strip_suffix(')')?
        .split(',');
    let points = [
        trees.next()?.trim().parse().ok()?,
        trees.next()?.trim().parse().ok()?,
        trees.next()?.trim().parse().ok()?,
    ];
    trees.next().is_none().then_some(points)
}

fn combatant_stats(f: &Fields) -> Option<CombatantStats> {
    let n = |index| f.num(index).ok();
    Some(CombatantStats {
        strength: n(3)?,
        agility: n(4)?,
        stamina: n(5)?,
        intellect: n(6)?,
        after_intellect: [n(7)?, n(8)?, n(9)?, n(10)?],
        crit: [n(11)?, n(12)?, n(13)?],
        speed: n(14)?,
        leech: n(15)?,
        haste: [n(16)?, n(17)?, n(18)?],
        avoidance: n(19)?,
        mastery: n(20)?,
        versatility: [n(21)?, n(22)?, n(23)?],
        armor: n(24)?,
    })
}

use openlogs_gamedata::{Curated, PhaseConfig, PhaseTrigger};
use openlogs_index::{GameFlavor, Outcome};

use crate::fight::{AuraAction, EventKind, Fight, FightKind};
use crate::timeline::{
    ABORTED_PULL_MS, Phase, PhaseKind, detect_phases, is_aborted, name_detected_phases,
};

/// The phases the Overview shows: a run's boss pulls and the trash between them; a pull's
/// configured phases, then Forever mechanics, then gaps in boss HP. Aborted pulls have no phases,
/// configured or detected.
pub(crate) fn fight_phases(
    fight: &Fight,
    curated: &Curated,
    boss_hp: &[Option<f32>],
    step_ms: u32,
) -> Vec<Phase> {
    if fight.kind == FightKind::Run {
        return run_phases(fight);
    }
    curated
        .phase_config(fight.encounter_id)
        .filter(|_| !is_aborted(fight))
        .map(|config| configured_phases(fight, config, boss_hp, step_ms))
        .filter(|phases| !phases.is_empty())
        .or_else(|| forever_phases(fight, boss_hp, step_ms))
        .unwrap_or_else(|| {
            let detected = detect_phases(boss_hp, step_ms, fight.duration_ms as u32);
            name_detected_phases(detected, fight.encounter_id, curated)
        })
}

/// Named phases from a config. Each trigger is searched strictly after the previous
/// phase started; phases whose trigger never fires within the pull are skipped.
pub fn configured_phases(
    fight: &Fight,
    config: &PhaseConfig,
    boss_hp: &[Option<f32>],
    step_ms: u32,
) -> Vec<Phase> {
    let duration = fight.duration_ms.min(u64::from(u32::MAX)) as u32;
    let mut starts: Vec<(String, u32)> = Vec::new();
    let mut after: i64 = -1;
    for rule in &config.phases {
        let found = match &rule.start {
            PhaseTrigger::Pull => (after < 0).then_some(0),
            PhaseTrigger::Cast { spell_id } => fight
                .events
                .iter()
                .find(|e| {
                    i64::from(e.t) > after
                        && e.spell == *spell_id
                        && matches!(e.kind, EventKind::CastStart | EventKind::CastSuccess)
                        && fight.actors.credited_player(e.source).is_none()
                })
                .map(|e| e.t as u32),
            PhaseTrigger::BossHpBelow { percent } => boss_hp
                .iter()
                .enumerate()
                .map(|(i, v)| (i as u32 * step_ms, v))
                .find(|&(t, v)| i64::from(t) > after && v.is_some_and(|v| v < *percent as f32))
                .map(|(t, _)| t),
            PhaseTrigger::UnitAppears { name } => fight
                .events
                .iter()
                .find(|e| {
                    i64::from(e.t) > after
                        && [e.source, e.target]
                            .iter()
                            .any(|&a| fight.actors.get(a).name.as_deref() == Some(name.as_str()))
                })
                .map(|e| e.t as u32),
        };
        if let Some(t) = found.filter(|&t| t < duration) {
            starts.push((rule.name.clone(), t));
            after = i64::from(t);
        }
    }
    starts
        .iter()
        .enumerate()
        .map(|(i, (name, start))| Phase {
            kind: PhaseKind::Boss,
            number: i as u32 + 1,
            start_ms: *start,
            end_ms: starts.get(i + 1).map_or(duration, |next| next.1),
            name: Some(name.clone()),
        })
        .collect()
}

/// Phases of a Mythic+ run: each boss encounter is a phase named after
/// its boss, and the time around them is trash. Together they cover the run without gaps or
/// overlaps. An aborted boss pull (a non-kill under [`ABORTED_PULL_MS`]) counts as trash.
pub fn run_phases(fight: &Fight) -> Vec<Phase> {
    let duration = fight.duration_ms.min(u64::from(u32::MAX)) as u32;
    let clamp = |ms: i32| u32::try_from(ms).unwrap_or(0).min(duration);
    let mut phases: Vec<Phase> = Vec::new();
    let mut cursor = 0;
    for encounter in &fight.encounters {
        let start = clamp(encounter.start_ms).max(cursor);
        let end = clamp(encounter.end_ms).max(start);
        let aborted =
            encounter.outcome != Outcome::Kill && u64::from(end - start) < ABORTED_PULL_MS;
        if end == start || aborted {
            continue;
        }
        if start > cursor {
            phases.push(numbered(&phases, PhaseKind::Trash, cursor, start, None));
        }
        let name = Some(encounter.name.clone());
        phases.push(numbered(&phases, PhaseKind::Boss, start, end, name));
        cursor = end;
    }
    if cursor < duration || phases.is_empty() {
        phases.push(numbered(&phases, PhaseKind::Trash, cursor, duration, None));
    }
    phases
}

/// A phase numbered after the earlier phases of its kind.
fn numbered(
    earlier: &[Phase],
    kind: PhaseKind,
    start_ms: u32,
    end_ms: u32,
    name: Option<String>,
) -> Phase {
    Phase {
        kind,
        number: earlier.iter().filter(|phase| phase.kind == kind).count() as u32 + 1,
        start_ms,
        end_ms,
        name,
    }
}

/// Forever mechanics take precedence over gaps in HP samples, but not user configs.
/// Phase numbers stay unique for timeline keys. Labels can recur (e.g. Kathris).
fn forever_phases(fight: &Fight, hp: &[Option<f32>], step_ms: u32) -> Option<Vec<Phase>> {
    if fight.flavor != Some(GameFlavor::Forever)
        || fight.kind != FightKind::Pull
        || is_aborted(fight)
    {
        return None;
    }
    let id = fight.encounter_id;
    let duration = u32::try_from(fight.duration_ms).unwrap_or(u32::MAX);
    let mut phases = vec![Phase {
        kind: PhaseKind::Boss,
        number: 1,
        start_ms: 0,
        end_ms: duration,
        name: Some("P1".into()),
    }];
    let mut stage = 1;
    let mut transition = |time: u32, next: u32, stage: &mut u32| {
        let last = phases.last_mut().unwrap();
        if time <= last.start_ms || time >= duration || *stage == next {
            return;
        }
        last.end_ms = time;
        *stage = next;
        phases.push(Phase {
            kind: PhaseKind::Boss,
            number: phases.len() as u32 + 1,
            start_ms: time,
            end_ms: duration,
            name: Some(format!("P{next}")),
        });
    };
    if id == 1084 {
        for (i, &value) in hp.iter().enumerate() {
            if let Some(percent) = value {
                let t = i as u32 * step_ms;
                if percent <= 40.0 && stage < 3 {
                    transition(t, 3, &mut stage);
                } else if percent <= 65.0 && stage == 1 {
                    transition(t, 2, &mut stage);
                }
            }
        }
    } else if matches!(
        id,
        3339..=3343 | 3345 | 3346 | 3348 | 3349 | 3486 | 3488 | 3490
    ) {
        for e in &fight.events {
            if e.t <= 0 || e.t as u32 >= duration {
                continue;
            }
            let next = match e.kind {
                EventKind::Heal(_)
                    if id == 3342
                        && stage == 1
                        && e.unit_hp.is_some_and(|hp| {
                            hp.max > 0
                                && hp.current == hp.max
                                && fight.actors.get(hp.actor).npc_id() == Some(250073)
                        }) =>
                {
                    2
                }
                EventKind::CastStart if id == 3341 && stage == 2 && e.spell == 1293989 => 3,
                EventKind::Aura { action, .. } if e.source == e.target => {
                    use AuraAction::{Applied, Removed};
                    match (id, e.spell, action, stage) {
                        (3340, 1272794, Applied, 1) => 2,
                        (3340, 1272794, Removed, 2) => 3,
                        (3341, 1271632, Removed, 1) => 2,
                        (3342, 1293889, Applied, 1) => 2,
                        (3343, 1294274, Applied, 1) => 2,
                        (3343, 1294270, Applied, 2) => 1,
                        (3345, 1287664, Applied, 2) => 3,
                        (3346, 1270498, Applied, 1) => 2,
                        (3346, 1270498, Removed, 2) => 1,
                        // Keep Dreamless Waking in the dream window: the second
                        // Brambles can first take damage during the stun.
                        (3348, 1270643, Applied, 1) => 2,
                        (3348, 1270648, Removed, 2) => 3,
                        (3349, 1269150, Applied, 1) => 2,
                        _ => continue,
                    }
                }
                EventKind::CastSuccess if fight.actors.credited_player(e.source).is_none() => {
                    match (id, e.spell, stage) {
                        (3341, 1293989, 2) => 3,
                        (3486, 1302496, 1) => 2,
                        (3488, 1295984, 1)
                        | (3488, 1296468, 2)
                        | (3488, 1296469, 3)
                        | (3488, 1295981, 4) => stage + 1,
                        (3490, 1292989, 1..=3) => stage + 1,
                        _ => continue,
                    }
                }
                // These bosses can be present but immune before entering combat.
                EventKind::Damage(d)
                    if matches!(id, 3339 | 3345)
                        && d.amount > 0
                        && fight.actors.credited_player(e.source).is_some() =>
                {
                    match (id, stage, fight.actors.get(e.target).npc_id()) {
                        (3339, 1, Some(250080)) | (3345, 1, Some(254472)) => 2,
                        (3339, 2, Some(261790)) => 3,
                        (3339, 3, Some(250081)) | (3345, 3, Some(254472)) => 4,
                        _ => continue,
                    }
                }
                _ => continue,
            };
            transition(e.t as u32, next, &mut stage);
        }
    }
    (phases.len() > 1).then_some(phases)
}

use std::collections::{BTreeMap, HashMap, HashSet};

use openlogs_analysis::{
    ActorId, ActorKind, AuraAction, AuraInterval, AuraType, DamageVia, Event, EventKind, Fight,
    FightKind, MissType, NO_SPELL, NOBODY, Overkill, SpellId, aura_intervals_from, boss_units,
    damage_done_amount, deaths, hits_enemy, is_distinct_hit,
};
use openlogs_gamedata::Role;
use openlogs_index::{GameFlavor, RosterEntry};
use serde::Serialize;

use crate::overview_dto::player_ref;
use crate::refs::name_of;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidBuffEvidence {
    duration_ms: u64,
    players: Vec<PlayerEvidence>,
    bosses: Vec<BossEvidence>,
    auras: Vec<AuraEvidence>,
    casts: Vec<CastEvidence>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerEvidence {
    actor: ActorId,
    name: String,
    class_id: Option<u32>,
    role: &'static str,
    damage: Vec<SchoolDamage>,
    alive: Vec<(i32, i32)>,
}

#[derive(Serialize)]
struct SchoolDamage {
    school: u32,
    amount: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BossEvidence {
    actor: ActorId,
    name: String,
    active: Vec<(i32, i32)>,
    damage_taken: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuraEvidence {
    spell_id: SpellId,
    target: ActorId,
    source: ActorId,
    start_ms: i32,
    end_ms: i32,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    estimated: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    stacks: Vec<StackSample>,
}

#[derive(Clone, Copy, Serialize)]
struct StackSample {
    t: i32,
    count: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CastEvidence {
    spell_id: SpellId,
    source: ActorId,
}

/// A compact view of a single fight for raid buff and debuff coverage. Damage uses the
/// Damage Done convention (overkill excluded), with each hit's logged school mask.
pub fn raid_buff_evidence(
    fight: &Fight,
    spell_ids: &[SpellId],
    roster: &[RosterEntry],
) -> RaidBuffEvidence {
    let end = fight.duration_ms.min(i32::MAX as u64) as i32;
    let selected: HashSet<_> = spell_ids.iter().copied().collect();
    let mut boss_actors = boss_units(fight);
    if boss_actors.is_empty() && fight.kind == FightKind::Pull {
        // Basic logs can lack the HP snapshots used to identify a council. Only
        // use an exact encounter name when there is no inferred boss roster.
        boss_actors.extend(fight.actors.iter().filter_map(|actor| {
            (actor.name.as_deref() == Some(&fight.name) && fight.actors.is_unowned_npc(actor.id))
                .then_some(actor.id)
        }));
    }

    let mut bosses: BTreeMap<_, _> = boss_actors
        .into_iter()
        .map(|actor| (actor, BossWindow::default()))
        .collect();
    let mut players = fight.roster.clone();
    let mut damage = HashMap::<ActorId, BTreeMap<u32, u64>>::new();
    let mut aura_events = Vec::new();
    let mut casts = Vec::new();
    let credited = |source| fight.actors.credited_player(source).unwrap_or(source);

    for event in fight.events.iter().take_while(|event| event.t <= end) {
        let tracked = selected.contains(&event.spell);
        if tracked && matches!(event.kind, EventKind::Aura { .. }) {
            aura_events.push(event);
        }
        if event.t < 0 {
            continue;
        }
        for actor in [credited(event.source), credited(event.target)] {
            if fight.actors.get(actor).kind == ActorKind::Player {
                players.insert(actor);
            }
        }
        for actor in [
            Some(event.source),
            Some(event.target),
            event.unit_hp.map(|hp| hp.actor),
        ]
        .into_iter()
        .flatten()
        {
            if let Some(boss) = bosses.get_mut(&actor) {
                boss.first.get_or_insert(event.t);
            }
        }
        if matches!(
            event.kind,
            EventKind::Died { unconscious: false } | EventKind::Destroyed | EventKind::Instakill
        ) && let Some(boss) = bosses.get_mut(&event.target)
        {
            boss.stop.get_or_insert(event.t);
        }
        if tracked
            && matches!(
                event.kind,
                EventKind::CastSuccess | EventKind::EmpowerEnd { .. }
            )
        {
            casts.push(CastEvidence {
                spell_id: event.spell,
                source: credited(event.source),
            });
        }

        let Some(player) = fight.actors.credited_player(event.source) else {
            continue;
        };
        let (school, amount) = match event.kind {
            EventKind::Damage(hit) if is_distinct_hit(&hit) && !hit.unlanded => {
                (hit.school, damage_done_amount(&hit, Overkill::Excluded))
            }
            EventKind::Missed(miss) if miss.miss_type == MissType::Absorb && !miss.unlanded => (
                if matches!(miss.via, DamageVia::Swing | DamageVia::SwingLanded) {
                    1
                } else {
                    fight
                        .spells
                        .get(&event.spell)
                        .map_or(0, |spell| spell.school)
                },
                miss.amount_missed,
            ),
            _ => continue,
        };
        if amount > 0 && hits_enemy(fight, event) {
            *damage.entry(player).or_default().entry(school).or_default() += amount;
            if let Some(boss) = bosses.get_mut(&event.target) {
                boss.damage_taken += amount;
            }
        }
    }

    let mut player_deaths = HashMap::<ActorId, Vec<(i32, Option<i32>)>>::new();
    for death in deaths(fight) {
        player_deaths
            .entry(death.player)
            .or_default()
            .push((death.t, death.dead_until));
    }
    let lives: HashMap<_, _> = player_deaths
        .into_iter()
        .map(|(actor, deaths)| (actor, alive_windows(end, deaths)))
        .collect();
    let players = players
        .into_iter()
        .map(|actor| {
            let player = player_ref(fight, actor);
            PlayerEvidence {
                actor,
                name: player.name,
                class_id: player.class_id,
                role: match player.role {
                    Some(Role::Tank) => "tank",
                    Some(Role::Healer) => "healer",
                    Some(Role::Damage) => "damage",
                    None => "unknown",
                },
                damage: damage
                    .remove(&actor)
                    .into_iter()
                    .flatten()
                    .map(|(school, amount)| SchoolDamage { school, amount })
                    .collect(),
                alive: lives
                    .get(&actor)
                    .cloned()
                    .unwrap_or_else(|| alive_windows(end, Vec::new())),
            }
        })
        .collect();
    let bosses = bosses
        .into_iter()
        .filter_map(|(actor, boss)| {
            let start = boss.first?;
            let stop = boss.stop.unwrap_or(end);
            Some(BossEvidence {
                actor,
                name: name_of(fight, actor).unwrap_or_default(),
                active: (start < stop)
                    .then_some((start, stop))
                    .into_iter()
                    .collect(),
                damage_taken: boss.damage_taken,
            })
        })
        .collect();
    let auras = aura_evidence(fight, &selected, &aura_events, &lives, roster);

    RaidBuffEvidence {
        duration_ms: fight.duration_ms,
        players,
        bosses,
        auras,
        casts,
    }
}

fn aura_evidence(
    fight: &Fight,
    selected: &HashSet<SpellId>,
    logged: &[&Event],
    lives: &HashMap<ActorId, Vec<(i32, i32)>>,
    roster: &[RosterEntry],
) -> Vec<AuraEvidence> {
    let (prelude, pull) = logged.split_at(logged.partition_point(|event| event.t < 0));
    let mut opening = opening_events(fight, selected, pull);
    let estimates = add_indexed_opening_events(fight, selected, roster, pull, &mut opening);
    let mut events: Vec<_> = prelude
        .iter()
        .copied()
        .chain(&opening)
        .chain(pull.iter().copied())
        .collect();
    if !estimates.is_empty() {
        events.sort_by_key(|event| event.t);
    }
    let mut stack_samples = HashMap::<(ActorId, SpellId, ActorId), Vec<StackSample>>::new();
    for &event in &events {
        let EventKind::Aura { action, stacks, .. } = event.kind else {
            continue;
        };
        let count = match action {
            AuraAction::Applied => Some(stacks.unwrap_or(1)),
            AuraAction::Removed => Some(0),
            AuraAction::AppliedDose | AuraAction::RemovedDose => stacks,
            _ => None,
        };
        if let Some(count) = count {
            stack_samples
                .entry((event.target, event.spell, event.source))
                .or_default()
                .push(StackSample { t: event.t, count });
        }
    }
    let mut result = Vec::new();
    for aura in aura_intervals_from(fight, events.into_iter()) {
        let source = fight
            .actors
            .credited_player(aura.source)
            .unwrap_or(aura.source);
        let samples = stack_samples
            .get(&(aura.target, aura.spell, aura.source))
            .map_or(&[][..], Vec::as_slice);
        let estimated_until = estimates
            .get(&(aura.target, aura.spell, aura.source))
            .copied()
            .unwrap_or(0);
        for (start, end) in aura_windows(&aura, lives.get(&aura.target).map(Vec::as_slice)) {
            let split = estimated_until.clamp(start, end);
            for (start_ms, end_ms, estimated) in [(start, split, true), (split, end, false)] {
                if start_ms == end_ms {
                    continue;
                }
                let before = samples.partition_point(|sample| sample.t < start_ms);
                let mut stacks = Vec::new();
                if start_ms == 0
                    && samples.get(before).is_none_or(|sample| sample.t > 0)
                    && aura.opened_ms.is_none_or(|t| t < 0)
                    && let Some(sample) = samples[..before].last().filter(|sample| sample.count > 1)
                {
                    stacks.push(StackSample {
                        t: start_ms,
                        count: sample.count,
                    });
                }
                stacks.extend(
                    samples[before..]
                        .iter()
                        .take_while(|sample| sample.t < end_ms)
                        .copied(),
                );
                result.push(AuraEvidence {
                    spell_id: aura.spell,
                    target: aura.target,
                    source,
                    start_ms,
                    end_ms,
                    estimated,
                    stacks,
                });
            }
        }
    }
    result
}

type AuraKey = (ActorId, SpellId, ActorId);

/// Add the finite opening segment without treating it as a logged cast. A
/// refresh before expiry transfers coverage to the observed event. Otherwise
/// a synthetic removal ends the estimate and prevents a later refresh from
/// implicitly reopening the aura at the start of the pull.
fn add_indexed_opening_events(
    fight: &Fight,
    selected: &HashSet<SpellId>,
    roster: &[RosterEntry],
    pull: &[&Event],
    opening: &mut Vec<Event>,
) -> HashMap<AuraKey, i32> {
    let mut estimates = HashMap::new();
    if fight.flavor != Some(GameFlavor::Forever) {
        return estimates;
    }
    let snapshots: HashSet<_> = opening
        .iter()
        .map(|event| (event.target, event.spell))
        .collect();
    let mut observed = HashMap::new();
    for event in pull.iter().filter(|event| {
        matches!(
            event.kind,
            EventKind::Aura {
                action: AuraAction::Applied | AuraAction::Refresh | AuraAction::AppliedDose,
                ..
            }
        )
    }) {
        observed
            .entry((event.target, event.spell, event.source))
            .or_insert(event.t);
    }
    for entry in roster {
        let Some(target) = fight.actors.id(&entry.guid) else {
            continue;
        };
        for buff in &entry.forever_raid_buffs {
            if !selected.contains(&buff.spell_id) || snapshots.contains(&(target, buff.spell_id)) {
                continue;
            }
            let expiry = i32::try_from(buff.remaining_ms).unwrap_or(i32::MAX);
            if expiry == 0 {
                continue;
            }
            let source = fight.actors.id(&buff.source_guid).unwrap_or(NOBODY);
            let key = (target, buff.spell_id, source);
            let refresh = observed.get(&key).copied().filter(|&t| t <= expiry);
            estimates.insert(key, refresh.unwrap_or(expiry));
            opening.push(opening_aura(
                target,
                buff.spell_id,
                source,
                0,
                AuraAction::Applied,
                Some(1),
            ));
            if refresh.is_none() && u64::from(buff.remaining_ms) < fight.duration_ms {
                opening.push(opening_aura(
                    target,
                    buff.spell_id,
                    source,
                    expiry,
                    AuraAction::Removed,
                    None,
                ));
            }
        }
    }
    estimates
}

fn opening_events(fight: &Fight, selected: &HashSet<SpellId>, pull: &[&Event]) -> Vec<Event> {
    let mut initial = BTreeMap::<_, u32>::new();
    for (&target, setup) in &fight.setups {
        let Some(prep) = &setup.preparation else {
            continue;
        };
        let Some(auras) = &prep.auras else { continue };
        for aura in auras
            .iter()
            .filter(|aura| selected.contains(&aura.spell_id))
        {
            let source = fight.actors.id(&aura.caster_guid).unwrap_or(NOBODY);
            let recorded = pull.iter().take_while(|e| e.t <= prep.at_ms).any(|e| {
                e.target == target
                    && e.source == source
                    && e.spell == aura.spell_id
                    && matches!(
                        e.kind,
                        EventKind::Aura {
                            action: AuraAction::Applied,
                            ..
                        }
                    )
            });
            if !recorded {
                let count = initial.entry((target, aura.spell_id, source)).or_default();
                *count = (*count).max(aura.stacks.max(1));
            }
        }
    }
    initial
        .into_iter()
        .map(|((target, spell, source), stacks)| {
            opening_aura(target, spell, source, 0, AuraAction::Applied, Some(stacks))
        })
        .collect()
}

fn opening_aura(
    target: ActorId,
    spell: SpellId,
    source: ActorId,
    t: i32,
    action: AuraAction,
    stacks: Option<u32>,
) -> Event {
    Event {
        t,
        source,
        target,
        spell,
        kind: EventKind::Aura {
            action,
            aura_type: AuraType::Buff,
            stacks,
            broken_by: NO_SPELL,
        },
        source_logged_hostile: false,
        target_logged_hostile: false,
        source_logged_raid_vehicle: false,
        unit_hp: None,
    }
}

fn aura_windows(aura: &AuraInterval, lives: Option<&[(i32, i32)]>) -> Vec<(i32, i32)> {
    let Some(lives) = lives else {
        return vec![(aura.start_ms, aura.end_ms)];
    };
    lives
        .iter()
        .filter_map(|&(born, died)| {
            let start = if born > aura.start_ms {
                // An old application cannot keep counting through death. The aura
                // needs new evidence in the next life even if its remove was lost.
                *aura.applied.iter().find(|&&t| t >= born)?
            } else {
                aura.start_ms
            };
            let end = died.min(aura.end_ms);
            (start < end).then_some((start, end))
        })
        .collect()
}

#[derive(Default)]
struct BossWindow {
    first: Option<i32>,
    stop: Option<i32>,
    damage_taken: u64,
}

fn alive_windows(end: i32, deaths: Vec<(i32, Option<i32>)>) -> Vec<(i32, i32)> {
    let mut alive = Vec::new();
    let mut start = 0;
    for (death, revived) in deaths {
        let stop = death.min(end);
        if start < stop {
            alive.push((start, stop));
        }
        start = revived.unwrap_or(end).min(end);
    }
    if start < end {
        alive.push((start, end));
    }
    alive
}

#[cfg(test)]
mod tests {
    use openlogs_analysis::{Actors, AuraType, NO_SPELL, NOBODY, UnitHp};
    use serde_json::json;

    use super::*;
    use crate::test_fight::{HOSTILE_FLAGS, PET_FLAGS, PLAYER_FLAGS, damage_event, fight, unit};

    #[test]
    fn indexed_opening_carries_only_until_expiry_refresh_or_death() {
        use openlogs_index::OpeningRaidBuff;

        let mut actors = Actors::new();
        let target = unit(&mut actors, "Player-1", "Recipient", PLAYER_FLAGS);
        let source = unit(&mut actors, "Player-2", "Caster", PLAYER_FLAGS);
        let event = |t, kind| Event {
            t,
            source,
            target,
            spell: NO_SPELL,
            kind,
            source_logged_hostile: false,
            target_logged_hostile: false,
            source_logged_raid_vehicle: false,
            unit_hp: None,
        };
        let mut fight = fight(
            actors,
            vec![
                opening_aura(target, 21564, source, 1000, AuraAction::Refresh, None),
                event(3000, EventKind::Died { unconscious: false }),
                event(5000, EventKind::Resurrect),
                opening_aura(target, 25898, source, 6000, AuraAction::Refresh, None),
            ],
        );
        fight.flavor = Some(GameFlavor::Forever);
        let roster = [RosterEntry {
            guid: "Player-1".into(),
            name: Some("Recipient".into()),
            spec_id: 0,
            talent_set: None,
            snapshot: None,
            bear_form: false,
            forever_flask: None,
            forever_timed_buffs: Vec::new(),
            forever_raid_buffs: [(25898, 2000), (21564, 10_000), (27841, 12_000)]
                .into_iter()
                .map(|(spell_id, remaining_ms)| OpeningRaidBuff {
                    spell_id,
                    remaining_ms,
                    source_guid: "Player-2".into(),
                })
                .collect(),
        }];
        let evidence = raid_buff_evidence(&fight, &[25898, 21564, 27841], &roster);
        assert!(
            evidence
                .auras
                .iter()
                .all(|aura| aura.target == target && aura.source == source)
        );
        let spans: Vec<_> = evidence
            .auras
            .iter()
            .map(|aura| (aura.spell_id, aura.start_ms, aura.end_ms, aura.estimated))
            .collect();
        assert_eq!(
            spans,
            [
                (21564, 0, 1000, true),
                (21564, 1000, 3000, false),
                (25898, 0, 2000, true),
                (25898, 6000, 20_000, false),
                (27841, 0, 3000, true),
            ]
        );
        assert!(evidence.casts.is_empty());
    }

    #[test]
    fn opening_snapshot_is_diagnostic_evidence_and_does_not_survive_a_death() {
        use openlogs_analysis::{OpeningAura, OpeningPreparation, Setup};
        use openlogs_parser::Timestamp;

        let mut actors = Actors::new();
        let target = unit(&mut actors, "Player-1", "Recipient", PLAYER_FLAGS);
        let source = unit(&mut actors, "Player-2", "Caster", PLAYER_FLAGS);
        let event = |t, spell, kind| Event {
            t,
            source,
            target,
            spell,
            kind,
            source_logged_hostile: false,
            target_logged_hostile: false,
            source_logged_raid_vehicle: false,
            unit_hp: None,
        };
        let aura = |action| EventKind::Aura {
            action,
            aura_type: AuraType::Buff,
            stacks: None,
            broken_by: NO_SPELL,
        };
        let mut fight = fight(
            actors,
            vec![
                event(40, 462854, aura(AuraAction::Applied)),
                event(3000, NO_SPELL, EventKind::Died { unconscious: false }),
                event(5000, 20707, EventKind::Resurrect),
                event(6000, 1459, aura(AuraAction::Applied)),
                event(7000, 1459, aura(AuraAction::Removed)),
            ],
        );
        fight.setups.insert(
            target,
            Setup {
                logged_ms: 70,
                logged_at: Timestamp(0),
                stats: None,
                gear: Vec::new(),
                talents: Vec::new(),
                talent_points: None,
                preparation: Some(OpeningPreparation {
                    prior_flask: None,
                    prior_timed_buffs: Vec::new(),
                    at_ms: 70,
                    aura_ids: Some(vec![1459, 6673, 462854]),
                    auras: Some(
                        [(1459, 2), (6673, 1), (462854, 1)]
                            .into_iter()
                            .map(|(spell_id, stacks)| OpeningAura {
                                caster_guid: "Player-2".to_string(),
                                spell_id,
                                stacks,
                            })
                            .collect(),
                    ),
                    weapons: None,
                }),
            },
        );
        let logged = openlogs_analysis::aura_intervals(&fight);
        assert!(!logged.iter().any(|interval| interval.spell == 6673));
        assert_eq!(
            logged
                .iter()
                .find(|interval| interval.spell == 1459)
                .unwrap()
                .start_ms,
            6000
        );

        let evidence = raid_buff_evidence(&fight, &[1459, 6673, 462854], &[]);
        assert!(
            evidence
                .auras
                .iter()
                .all(|aura| aura.source == source && aura.target == target)
        );
        let spans: Vec<_> = evidence
            .auras
            .iter()
            .map(|aura| (aura.spell_id, aura.start_ms, aura.end_ms))
            .collect();
        assert_eq!(
            spans,
            [
                (1459, 0, 3000),
                (1459, 6000, 7000),
                (6673, 0, 3000),
                (462854, 40, 3000)
            ]
        );
        assert_eq!(evidence.auras[0].stacks[0].count, 2);
        assert_eq!(evidence.auras[1].stacks[0].count, 1);
        assert!(evidence.casts.is_empty());
    }

    #[test]
    fn evidence_tracks_school_ownership_lives_and_selected_aura_windows() {
        let mut actors = Actors::new();
        let player = unit(&mut actors, "Player-1", "Leader", PLAYER_FLAGS);
        let pet = unit(&mut actors, "Pet-1", "Companion", PET_FLAGS);
        actors.set_owner(pet, player);
        let boss = unit(
            &mut actors,
            "Creature-0-1-1-1-123-1",
            "Ula'tek",
            HOSTILE_FLAGS,
        );
        let event = |t, source, target, spell, kind| openlogs_analysis::Event {
            t,
            source,
            target,
            spell,
            kind,
            source_logged_hostile: false,
            target_logged_hostile: target == boss,
            source_logged_raid_vehicle: false,
            unit_hp: None,
        };
        let aura = |action, stacks| EventKind::Aura {
            action,
            stacks,
            aura_type: AuraType::Debuff,
            broken_by: NO_SPELL,
        };
        let mut hit = damage_event(500, pet, boss, 555, 100, NOBODY);
        if let EventKind::Damage(ref mut damage) = hit.kind {
            damage.school = 5;
            damage.overkill = 10;
        }
        hit.unit_hp = Some(UnitHp {
            actor: boss,
            current: 900,
            max: 1000,
        });
        let fight = fight(
            actors,
            vec![
                event(-1000, pet, boss, 100, aura(AuraAction::Applied, None)),
                event(-500, pet, boss, 100, aura(AuraAction::AppliedDose, Some(2))),
                hit,
                event(700, pet, boss, 100, EventKind::CastSuccess),
                event(720, pet, boss, 100, aura(AuraAction::AppliedDose, Some(3))),
                damage_event(1000, player, boss, 556, 20, NOBODY),
                damage_event(1100, player, boss, 777, 999, player),
                event(2000, pet, boss, 100, aura(AuraAction::Removed, None)),
                event(2000, player, player, 200, aura(AuraAction::Applied, None)),
                event(
                    3000,
                    boss,
                    player,
                    NO_SPELL,
                    EventKind::Died { unconscious: false },
                ),
                event(5000, player, player, 20707, EventKind::Resurrect),
                event(
                    6000,
                    player,
                    boss,
                    NO_SPELL,
                    EventKind::Died { unconscious: false },
                ),
            ],
        );
        let evidence = serde_json::to_value(raid_buff_evidence(&fight, &[100], &[])).unwrap();
        assert_eq!(
            evidence["players"],
            json!([{
                "actor": player,
                "name": "Leader",
                "classId": null,
                "role": "unknown",
                "damage": [{"school": 1, "amount": 20}, {"school": 5, "amount": 90}],
                "alive": [[0, 3000], [5000, 20000]]
            }])
        );
        assert_eq!(
            evidence["bosses"],
            json!([{
                "actor": boss, "name": "Ula'tek", "damageTaken": 110, "active": [[500, 6000]]
            }])
        );
        assert_eq!(
            evidence["auras"],
            json!([{
                "spellId": 100, "target": boss, "source": player,
                "startMs": 0, "endMs": 2000, "stacks": [{"t": 0, "count": 2}, {"t": 720, "count": 3}]
            }])
        );
        assert_eq!(
            evidence["casts"],
            json!([{"spellId": 100, "source": player}])
        );
    }
}

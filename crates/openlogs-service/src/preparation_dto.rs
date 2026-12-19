use openlogs_analysis::{ActorId, ActorKind, AuraType, Fight, SpellId, aura_intervals};
use openlogs_index::GameFlavor;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparationPullDto {
    pub duration_ms: u64,
    pub players: Vec<PreparationPlayerDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparationPlayerDto {
    pub player: ActorId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prior_flask: Option<SpellId>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub prior_timed_buffs: Vec<SpellId>,
    pub at_ms: Option<i32>,
    pub aura_ids: Option<Vec<SpellId>>,
    pub weapons: Option<Vec<PreparationWeaponDto>>,
    pub intervals: Vec<PreparationIntervalDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WeaponHandDto {
    MainHand,
    OffHand,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparationWeaponDto {
    pub slot: WeaponHandDto,
    pub item_id: u32,
    pub temporary_enchant_id: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparationIntervalDto {
    pub spell_id: SpellId,
    pub start_ms: i32,
    pub end_ms: i32,
}

pub(crate) fn preparation(fight: &Fight, roster: &[ActorId]) -> Option<PreparationPullDto> {
    let game = match fight.flavor {
        Some(GameFlavor::Forever) => "forever",
        Some(GameFlavor::Retail) => "retail",
        Some(GameFlavor::Titan) => "titan",
        Some(GameFlavor::Pandaria) => "pandaria",
        _ => return None,
    };
    Some(preparation_with_ids(
        fight,
        roster,
        openlogs_gamedata::preparation_aura_ids(game)?,
    ))
}

fn preparation_with_ids(
    fight: &Fight,
    roster: &[ActorId],
    aura_ids: &BTreeSet<SpellId>,
) -> PreparationPullDto {
    // A carried ID, prelude buff or nearby friendly player does not establish
    // participation. Use the indexed roster or actual in-pull observations.
    let mut participants: BTreeSet<_> = fight.roster.iter().copied().collect();
    participants.extend(
        fight
            .setups
            .iter()
            .filter_map(|(&id, setup)| setup.preparation.as_ref().map(|_| id)),
    );
    let listed: BTreeSet<_> = roster.iter().copied().collect();
    for event in fight.events.iter().filter(|event| event.t >= 0) {
        for id in [event.source, event.target] {
            let actor = fight.actors.get(id);
            if actor.kind == ActorKind::Player && (actor.is_friendly() || listed.contains(&id)) {
                participants.insert(id);
            }
        }
    }
    let mut by_player: BTreeMap<ActorId, Vec<PreparationIntervalDto>> = BTreeMap::new();
    if !aura_ids.is_empty() {
        for aura in aura_intervals(fight) {
            if aura.aura_type == AuraType::Buff
                && aura_ids.contains(&aura.spell)
                && participants.contains(&aura.target)
            {
                by_player
                    .entry(aura.target)
                    .or_default()
                    .push(PreparationIntervalDto {
                        spell_id: aura.spell,
                        start_ms: aura.start_ms,
                        end_ms: aura.end_ms,
                    });
            }
        }
    }
    let players = participants
        .into_iter()
        .map(|player| {
            let snapshot = fight
                .setups
                .get(&player)
                .and_then(|setup| setup.preparation.as_ref());
            let weapons = snapshot
                .and_then(|snap| snap.weapons.as_ref())
                .map(|weapons| {
                    weapons
                        .iter()
                        .map(|weapon| PreparationWeaponDto {
                            slot: if weapon.position == 15 {
                                WeaponHandDto::MainHand
                            } else {
                                WeaponHandDto::OffHand
                            },
                            item_id: weapon.item_id,
                            temporary_enchant_id: weapon.temporary_enchant_id,
                        })
                        .collect()
                });
            let mut intervals = by_player.remove(&player).unwrap_or_default();
            intervals.sort_unstable_by_key(|aura| (aura.start_ms, aura.spell_id, aura.end_ms));
            PreparationPlayerDto {
                player,
                prior_flask: snapshot.and_then(|snap| snap.prior_flask),
                prior_timed_buffs: snapshot
                    .map(|snap| snap.prior_timed_buffs.clone())
                    .unwrap_or_default(),
                at_ms: snapshot.map(|snap| snap.at_ms),
                aura_ids: snapshot.and_then(|snap| snap.aura_ids.clone()),
                weapons,
                intervals,
            }
        })
        .collect();
    PreparationPullDto {
        duration_ms: fight.duration_ms,
        players,
    }
}

#[cfg(test)]
mod tests {
    use openlogs_analysis::{Actors, AuraAction, Event, EventKind, NO_SPELL};
    use serde_json::json;

    use crate::test_fight::{PLAYER_FLAGS, fight, unit};

    use super::*;

    #[test]
    fn interval_evidence_does_not_turn_an_unobserved_snapshot_into_confirmed_absence() {
        let mut actors = Actors::new();
        let prior = unit(&mut actors, "Player-1", "Earlier pull", PLAYER_FLAGS);
        let mut actors = actors.carried_over();
        let here = unit(&mut actors, "Player-2", "This pull", PLAYER_FLAGS);
        let prelude = unit(&mut actors, "Player-3", "Prelude only", PLAYER_FLAGS);
        let event = |t, spell, action| Event {
            t,
            source: here,
            target: here,
            spell,
            kind: EventKind::Aura {
                action,
                aura_type: AuraType::Buff,
                stacks: None,
                broken_by: NO_SPELL,
            },
            source_logged_hostile: false,
            target_logged_hostile: false,
            source_logged_raid_vehicle: false,
            unit_hp: None,
        };
        let fight = fight(
            actors,
            vec![
                Event {
                    source: prelude,
                    target: prelude,
                    ..event(-2_000, 1126, AuraAction::Applied)
                },
                event(100, 1126, AuraAction::Applied),
                event(900, 1126, AuraAction::Removed),
                event(300, 1459, AuraAction::Applied),
            ],
        );
        let data = preparation_with_ids(&fight, &[], &BTreeSet::from([1126]));
        assert!(
            data.players
                .iter()
                .all(|player| player.player != prior && player.player != prelude)
        );
        assert_eq!(
            serde_json::to_value(data).unwrap(),
            json!({
                "durationMs": 20000,
                "players": [{
                    "player": here, "atMs": null, "auraIds": null, "weapons": null,
                    "intervals": [{ "spellId": 1126, "startMs": 100, "endMs": 900 }],
                }],
            })
        );
    }
}

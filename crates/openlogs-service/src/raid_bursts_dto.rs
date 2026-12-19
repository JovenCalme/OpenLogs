use std::collections::BTreeMap;

use openlogs_analysis::{
    ActorId, Fight, RAID_BURST_DEATH_WINDOW_MS, RAID_BURST_MIN_PLAYERS, RAID_BURST_WINDOW_MS,
    SpellId,
};
use serde::Serialize;

use crate::overview_dto::{PlayerRef, SpellRef};
use crate::refs::{Refs, name_of};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidBurstDto {
    spell_id: SpellId,
    source_name: Option<String>,
    start_ms: i32,
    end_ms: i32,
    damage: u64,
    absorbed: u64,
    hits: u32,
    players: Vec<ActorId>,
    health_samples: usize,
    average_damage_pct: Option<f64>,
    max_damage_pct: Option<f64>,
    deaths: Vec<ActorId>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidBurstsDto {
    window_ms: i32,
    death_window_ms: i32,
    min_players: usize,
    total_bursts: usize,
    bursts: Vec<RaidBurstDto>,
    roster: Vec<PlayerRef>,
    spells: BTreeMap<SpellId, SpellRef>,
}

pub fn raid_bursts(fight: &Fight) -> RaidBurstsDto {
    let report = openlogs_analysis::raid_bursts(fight);
    let mut refs = Refs::default();
    let bursts = report
        .bursts
        .into_iter()
        .map(|burst| RaidBurstDto {
            spell_id: refs.spell(fight, burst.spell),
            source_name: name_of(fight, burst.source),
            start_ms: burst.start_ms,
            end_ms: burst.end_ms,
            damage: burst.damage,
            absorbed: burst.absorbed,
            hits: burst.hits,
            players: burst
                .players
                .into_iter()
                .map(|id| refs.player(id))
                .collect(),
            health_samples: burst.health_samples,
            average_damage_pct: burst.average_damage_pct,
            max_damage_pct: burst.max_damage_pct,
            deaths: burst.deaths,
        })
        .collect();
    let (roster, spells) = refs.finish(fight);
    RaidBurstsDto {
        window_ms: RAID_BURST_WINDOW_MS,
        death_window_ms: RAID_BURST_DEATH_WINDOW_MS,
        min_players: RAID_BURST_MIN_PLAYERS,
        total_bursts: report.total_bursts,
        bursts,
        roster,
        spells,
    }
}

#[cfg(test)]
mod tests {
    use openlogs_analysis::{Actors, Event, EventKind, NOBODY, UnitHp};

    use super::*;
    use crate::test_fight::{HOSTILE_FLAGS, PLAYER_FLAGS, damage_event, fight, unit};

    #[test]
    fn ranges_are_distinct_and_matches_deaths_only_after_their_victims_were_hit() {
        let mut actors = Actors::new();
        let boss = unit(&mut actors, "Creature-0-1-1-1-1-1", "Boss", HOSTILE_FLAGS);
        let add = unit(&mut actors, "Creature-0-1-1-1-1-2", "Add", HOSTILE_FLAGS);
        let [a, b, c] =
            ["1", "2", "3"].map(|p| unit(&mut actors, &format!("Player-{p}"), p, PLAYER_FLAGS));
        let hit = |time, source, target, amount| Event {
            source_logged_hostile: true,
            target_logged_hostile: false,
            source_logged_raid_vehicle: false,
            ..damage_event(time, source, target, 10, amount, NOBODY)
        };
        let died = |time, target, unconscious| Event {
            source_logged_hostile: false,
            kind: EventKind::Died { unconscious },
            ..hit(time, NOBODY, target, 0)
        };
        let mut last = hit(2_500, boss, c, 150);
        let hp_sample = |event, actor, max| Event {
            unit_hp: Some(UnitHp {
                actor,
                current: max,
                max,
            }),
            ..event
        };
        let EventKind::Damage(ref mut damage) = last.kind else {
            unreachable!()
        };
        damage.overkill = 50;
        damage.absorbed = 10;
        let mut duplicate = hit(2_450, boss, c, 200);
        let EventKind::Damage(ref mut damage) = duplicate.kind else {
            unreachable!()
        };
        damage.supporter = a;
        let result = raid_bursts(&fight(
            actors,
            vec![
                hp_sample(hit(500, add, a, 0), c, 500),
                hp_sample(hit(1_000, boss, a, 100), a, 1_000),
                hp_sample(hit(1_100, boss, a, 100), b, 2_000),
                hit(1_150, add, c, 500),
                hit(1_250, add, a, 500),
                hit(2_400, boss, b, 100),
                duplicate,
                last,
                died(2_501, a, true),
                died(2_600, b, false),
                hit(6_000, boss, a, 500),
                hit(6_010, boss, b, 500),
                hit(7_000, boss, c, 500),
            ],
        ));
        assert_eq!(result.total_bursts, 2);
        let first = &result.bursts[0];
        assert_eq!(
            (
                first.start_ms,
                first.end_ms,
                first.damage,
                first.absorbed,
                first.hits
            ),
            (1_000, 2_500, 400, 10, 4)
        );
        assert_eq!(first.players, [a, b, c]);
        assert_eq!(first.deaths, [b]);
        assert_eq!(first.health_samples, 2);
        assert_eq!(first.average_damage_pct, Some(12.5));
        assert_eq!(first.max_damage_pct, Some(20.0));
        assert!(result.bursts[1].deaths.is_empty());
        assert_eq!(result.bursts[1].health_samples, 0);
        assert_eq!(result.bursts[1].average_damage_pct, None);
        assert_eq!(result.bursts[1].max_damage_pct, None);
    }
}

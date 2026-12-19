//! Compact evidence for a whole log's boss attempts, accumulated as each pull is read.

use std::collections::{BTreeMap, BTreeSet};

use openlogs_analysis::{
    ActorId, Fight, RAID_BURST_DEATH_WINDOW_MS, SpellId, consumable_uses, death_context, deaths,
    defensive_uses, listed_player, pull_throughput, raid_bursts_with_deaths, recent_death_events,
};
use openlogs_gamedata::Curated;
use serde::Serialize;

use crate::overview_dto::{
    DeathDto, PlayerRef, SpellRef, death_dto, note_spell, player_ref, without_shields,
};
use crate::recap_dto::{RecapEventDto, recap_event_dto};
use crate::refs::name_of;
use crate::set_merge::{DeathSignalDto, DeathSpellDto};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidOverviewPull {
    pub fight_index: u32,
    pub duration_ms: u64,
    pub player_count: usize,
    pub death_count: usize,
    pub damage_done: u64,
    pub healing_done: u64,
    pub deaths: Vec<DeathSignalDto>,
    pub first_death: Option<DeathDto>,
    pub first_death_events: Vec<RecapEventDto>,
    pub bursts: Vec<RaidOverviewBurst>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidOverviewBurst {
    spell_id: SpellId,
    source_name: Option<String>,
    start_ms: i32,
    end_ms: i32,
    damage: u64,
    player_count: usize,
    following_deaths: usize,
    direct_deaths: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidOverviewMember {
    pub player: PlayerRef,
    pub deaths: usize,
    pub damage_done: u64,
    pub healing_done: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidOverviewDto {
    pub pulls: Vec<RaidOverviewPull>,
    pub members: Vec<RaidOverviewMember>,
    pub spells: BTreeMap<SpellId, SpellRef>,
}

#[derive(Default)]
pub struct RaidOverviewAcc {
    pulls: Vec<RaidOverviewPull>,
    members: BTreeMap<ActorId, RaidOverviewMember>,
    spells: BTreeMap<SpellId, SpellRef>,
}

impl RaidOverviewAcc {
    /// The set engine carries actor ids across pulls by GUID and clears per-pull facts.
    pub fn add(&mut self, fight_index: u32, fight: &Fight, curated: &Curated) {
        let deaths = deaths(fight);
        let mut members: BTreeSet<_> = fight.roster.iter().copied().collect();
        members.extend(
            fight
                .actors
                .players()
                .filter(|actor| listed_player(fight, actor.id))
                .map(|actor| actor.id),
        );
        // Some exports omit COMBATANT_INFO. Group-affiliated players observed in the
        // encounter still count. Starting with events excludes actors only seen before it.
        for event in fight.events.iter().filter(|event| event.t >= 0) {
            for id in [event.source, event.target] {
                let actor = fight.actors.get(id);
                if actor.kind == openlogs_analysis::ActorKind::Player && actor.is_friendly() {
                    members.insert(id);
                }
            }
        }
        members.extend(deaths.iter().map(|death| death.player));
        let throughput = pull_throughput(fight);
        members.extend(throughput.keys().copied());

        let (mut damage_done, mut healing_done) = (0, 0);
        for &id in &members {
            let player = player_ref(fight, id);
            let entry = self
                .members
                .entry(id)
                .or_insert_with(|| RaidOverviewMember {
                    player: player.clone(),
                    deaths: 0,
                    damage_done: 0,
                    healing_done: 0,
                });
            let knowledge =
                |player: &PlayerRef| (player.spec_name.is_some(), player.class_id.is_some());
            if knowledge(&player) >= knowledge(&entry.player) {
                entry.player = player;
            }
            if let Some(&(damage, healing)) = throughput.get(&id) {
                entry.damage_done += damage;
                entry.healing_done += healing;
                damage_done += damage;
                healing_done += healing;
            }
        }

        let first_death = deaths.first().map(|death| {
            let context = death_context(
                fight,
                curated,
                death,
                &consumable_uses(fight, curated),
                &defensive_uses(fight, curated),
            );
            death_dto(
                fight,
                curated,
                death,
                &without_shields(curated, &context),
                &mut self.spells,
            )
        });
        let first_death_events = deaths.first().map_or_else(Vec::new, |death| {
            recent_death_events(fight, death, 4)
                .iter()
                .map(|event| recap_event_dto(fight, &mut self.spells, event))
                .collect()
        });
        let bursts = raid_bursts_with_deaths(fight, &deaths)
            .bursts
            .into_iter()
            .map(|burst| {
                note_spell(fight, &mut self.spells, burst.spell, "");
                let direct_deaths: BTreeSet<_> = deaths
                    .iter()
                    .filter(|death| {
                        burst.deaths.contains(&death.player)
                            && death.t <= burst.end_ms.saturating_add(RAID_BURST_DEATH_WINDOW_MS)
                            && death.killing_blow.is_some_and(|hit| {
                                hit.spell == burst.spell
                                    && hit.source == burst.source
                                    && hit.t >= burst.start_ms
                                    && hit.t <= burst.end_ms
                            })
                    })
                    .map(|death| death.player)
                    .collect();
                RaidOverviewBurst {
                    spell_id: burst.spell,
                    source_name: name_of(fight, burst.source),
                    start_ms: burst.start_ms,
                    end_ms: burst.end_ms,
                    damage: burst.damage,
                    player_count: burst.players.len(),
                    following_deaths: burst.deaths.len(),
                    direct_deaths: direct_deaths.len(),
                }
            })
            .collect();
        let mut spell = |spell_id, environmental| {
            if let Some(info) = fight.spells.get(&spell_id) {
                let known = self.spells.entry(spell_id).or_insert_with(|| SpellRef {
                    name: info.name.clone(),
                });
                if known.name.is_empty() {
                    known.name.clone_from(&info.name);
                }
            }
            DeathSpellDto {
                spell_id,
                environmental,
            }
        };
        let signals = deaths
            .iter()
            .map(|death| DeathSignalDto {
                player: death.player,
                t: death.t,
                resurrected_at: death.resurrected_at,
                dead_until: death.dead_until,
                killing_blow: death
                    .killing_blow
                    .map(|hit| spell(hit.spell, hit.environmental)),
                damage_last_5s: death
                    .damage_last_5s
                    .iter()
                    .map(|hit| spell(hit.spell, hit.environmental))
                    .collect(),
            })
            .collect();
        for death in &deaths {
            if let Some(member) = self.members.get_mut(&death.player) {
                member.deaths += 1;
            }
        }
        self.pulls.push(RaidOverviewPull {
            fight_index,
            duration_ms: fight.duration_ms,
            player_count: members.len(),
            death_count: deaths.len(),
            damage_done,
            healing_done,
            deaths: signals,
            first_death,
            first_death_events,
            bursts,
        });
    }

    pub fn finish(self) -> RaidOverviewDto {
        let mut members: Vec<_> = self.members.into_values().collect();
        members.sort_unstable_by(|a, b| {
            a.player.name
                .cmp(&b.player.name)
                .then_with(|| a.player.actor_id.cmp(&b.player.actor_id))
        });
        RaidOverviewDto {
            pulls: self.pulls,
            members,
            spells: self.spells,
        }
    }
}

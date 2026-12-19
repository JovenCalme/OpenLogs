mod auras;
mod casts;
mod effects;
mod health;
mod position;
mod power;
mod targets;
mod tracks;
mod units;

use std::collections::{BTreeMap, BTreeSet};

use openlogs_gamedata::{ArenaFrame, ChannelSpells, Curated, SpellClasses};
use openlogs_index::MapBounds;

pub use auras::{AuraCategory, ReplayAura, StackChange};
pub use casts::{ReplayCast, ReplayCastOutcome};
pub use effects::{AffectedSpan, EffectAnchorAt, EffectInstance};
pub use health::HealthTrack;
pub use power::PowerTrack;
pub use targets::TargetTrack;
pub use tracks::Track;
pub use units::{ReplayUnit, UnitKind};

use crate::actors::{ActorId, NOBODY};
use crate::auras::aura_intervals;
use crate::deaths::deaths;
use crate::fight::{
    DamageVia, EventKind, Fight, MarkerInterval, NO_SPELL, SpellId, WorldMarkerInterval,
};
use crate::overview::BOSS_HP_STEP_MS;
use crate::phases::fight_phases;
use crate::timeline::{Phase, boss_hp_series, boss_units};
use units::Roster;

/// Everything the replay of one fight draws. Prelude data is cut at the start line: tracks keep
/// their last sample before it, everything else starts at 0.
#[derive(Debug, Clone, PartialEq)]
pub struct Replay {
    pub duration_ms: u64,
    pub units: Vec<ReplayUnit>,
    pub tracks: Vec<Track>,
    pub health: Vec<HealthTrack>,
    /// Each unit's primary power.
    pub power: Vec<PowerTrack>,
    /// Each unit's target, per change.
    pub targets: Vec<TargetTrack>,
    pub casts: Vec<ReplayCast>,
    /// Auto-attack timestamps by positioned actor, including dodges and misses.
    pub swings: BTreeMap<ActorId, Vec<i32>>,
    pub weapon_hits: Vec<ReplayWeaponHit>,
    pub spell_impacts: Vec<ReplaySpellImpactTrack>,
    pub auras: Vec<ReplayAura>,
    pub raid_markers: Vec<MarkerInterval>,
    pub world_markers: Vec<WorldMarkerInterval>,
    pub effects: Vec<EffectInstance>,
    pub phases: Vec<Phase>,
    pub deaths: Vec<ReplayDeath>,
    /// The log's bounds of the maps the tracks are on, sorted by map ID; maps the log wrote no
    /// bounds for are left out.
    pub maps: Vec<MapBounds>,
    pub arena_frame: Option<ArenaFrame>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReplayDeath {
    pub actor: ActorId,
    pub t: i32,
    /// When the unit was alive again; `None`: dead to the end.
    pub until: Option<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReplayWeaponHit {
    pub t: i32,
    pub source: ActorId,
    pub target: ActorId,
    pub ranged: bool,
    pub missed: bool,
}

/// Logged contacts of one spell. Casterless contacts can still be anchored on a victim.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReplaySpellImpactTrack {
    pub source: ActorId,
    pub spell: SpellId,
    pub school: u32,
    pub periodic: bool,
    pub helpful: bool,
    pub t: Vec<i32>,
    pub target: Vec<ActorId>,
}

pub fn replay(
    fight: &Fight,
    curated: &Curated,
    channels: &ChannelSpells,
    spell_classes: &SpellClasses,
) -> Replay {
    let bosses = boss_units(fight);
    let roster = Roster::new(fight, &bosses);
    let boss_hp = boss_hp_series(fight, &bosses, BOSS_HP_STEP_MS);
    let tracks = tracks::tracks(fight, &roster.units);
    let intervals = aura_intervals(fight);
    let (casts, channel_ends) = casts::casts(fight, curated, channels, &roster);
    let effects = effects::effects(fight, curated, &tracks, &intervals, &channel_ends);
    Replay {
        duration_ms: fight.duration_ms,
        health: health::health(fight, &roster),
        power: power::power(fight, &roster),
        targets: targets::targets(fight, &roster),
        casts,
        swings: replay_swings(fight, &tracks),
        weapon_hits: replay_weapon_hits(fight, &roster, &tracks),
        spell_impacts: spell_impacts(fight, &roster, &tracks),
        auras: auras::auras(fight, curated, spell_classes, &roster, &intervals),
        raid_markers: fight
            .raid_markers
            .iter()
            .filter_map(|marker| {
                let (start_ms, end_ms) = from_pull_start(marker.start_ms, marker.end_ms)?;
                Some(MarkerInterval {
                    start_ms,
                    end_ms,
                    ..*marker
                })
            })
            .collect(),
        world_markers: fight
            .world_markers
            .iter()
            .filter_map(|marker| {
                let (start_ms, end_ms) = from_pull_start(marker.start_ms, marker.end_ms)?;
                Some(WorldMarkerInterval {
                    start_ms,
                    end_ms,
                    ..*marker
                })
            })
            .collect(),
        effects,
        maps: maps_of(fight, &tracks),
        arena_frame: curated.arena_frame(fight.encounter_id).copied(),
        tracks,
        phases: fight_phases(fight, curated, &boss_hp, BOSS_HP_STEP_MS),
        deaths: replay_deaths(fight, &roster),
        units: roster.units,
    }
}

fn spell_impacts(fight: &Fight, roster: &Roster, tracks: &[Track]) -> Vec<ReplaySpellImpactTrack> {
    let positioned: BTreeSet<_> = tracks.iter().map(|track| track.actor).collect();
    let friendly_sources: BTreeSet<_> = roster
        .units
        .iter()
        .filter(|unit| {
            positioned.contains(&unit.actor)
                && match unit.kind {
                    UnitKind::Player => true,
                    UnitKind::Pet => fight.actors.credited_player(unit.actor).is_some(),
                    _ => false,
                }
        })
        .map(|unit| unit.actor)
        .collect();
    let mut impacts = BTreeMap::new();
    for event in &fight.events {
        if event.t < 0
            || event.spell == NO_SPELL
            || !positioned.contains(&event.target)
            || (event.source != NOBODY
                && !friendly_sources.contains(&event.source)
                && !matches!(
                    roster.kind(event.source),
                    Some(UnitKind::Boss | UnitKind::Add)
                )
                && !(event.source_logged_hostile && fight.actors.is_unowned_npc(event.source)))
        {
            continue;
        }
        let spell_school = || {
            fight
                .spells
                .get(&event.spell)
                .map_or(0, |spell| spell.school)
        };
        let (school, periodic, helpful) = match event.kind {
            EventKind::Damage(damage)
                if damage.supporter == NOBODY
                    && !matches!(
                        damage.via,
                        DamageVia::Swing | DamageVia::SwingLanded | DamageVia::Environmental
                    )
                    && !(roster.kind(event.source) == Some(UnitKind::Player)
                        && is_ranged_weapon_hit(damage.via, event.spell)) =>
            {
                (damage.school, damage.via == DamageVia::Periodic, false)
            }
            EventKind::Heal(heal) if heal.supporter == NOBODY && event.source != NOBODY => {
                (spell_school(), heal.periodic, true)
            }
            EventKind::Instakill => (spell_school(), false, false),
            _ => continue,
        };
        let track = impacts
            .entry((event.source, event.spell, school, periodic, helpful))
            .or_insert_with(|| ReplaySpellImpactTrack {
                source: event.source,
                spell: event.spell,
                school,
                periodic,
                helpful,
                t: Vec::new(),
                target: Vec::new(),
            });
        // Multiple advanced samples of one contact can be interleaved with other victims.
        let already_recorded = track
            .t
            .iter()
            .zip(&track.target)
            .rev()
            .take_while(|&(&time, _)| time == event.t)
            .any(|(_, &target)| target == event.target);
        if !already_recorded {
            track.t.push(event.t);
            track.target.push(event.target);
        }
    }
    impacts.into_values().collect()
}

fn is_ranged_weapon_hit(via: DamageVia, spell: SpellId) -> bool {
    via == DamageVia::Range || (via == DamageVia::Spell && spell == 75)
}

fn replay_weapon_hits(fight: &Fight, roster: &Roster, tracks: &[Track]) -> Vec<ReplayWeaponHit> {
    let positioned: BTreeSet<_> = tracks.iter().map(|track| track.actor).collect();
    let mut recent = BTreeMap::new();
    let mut hits = Vec::new();
    for event in &fight.events {
        if event.t < 0
            || !positioned.contains(&event.target)
            || roster.kind(event.source) != Some(UnitKind::Player)
            || !positioned.contains(&event.source)
        {
            continue;
        }
        let (via, missed) = match event.kind {
            EventKind::Damage(damage) if damage.supporter == NOBODY => (damage.via, false),
            EventKind::Missed(miss) => (miss.via, true),
            _ => continue,
        };
        let ranged = is_ranged_weapon_hit(via, event.spell);
        if !(ranged || matches!(via, DamageVia::Swing | DamageVia::SwingLanded)) {
            continue;
        }
        // Advanced logs can write the attacker's and victim's samples for one hit.
        let key = (event.source, event.target, ranged);
        if recent.get(&key).is_some_and(|&prev| event.t - prev < 90) {
            continue;
        }
        recent.insert(key, event.t);
        hits.push(ReplayWeaponHit {
            t: event.t,
            source: event.source,
            target: event.target,
            ranged,
            missed,
        });
    }
    hits
}

fn replay_swings(fight: &Fight, tracks: &[Track]) -> BTreeMap<ActorId, Vec<i32>> {
    let positioned: BTreeSet<_> = tracks.iter().map(|track| track.actor).collect();
    let mut swings: BTreeMap<_, Vec<_>> = BTreeMap::new();
    for event in &fight.events {
        if event.t < 0 {
            continue;
        }
        let swing = match event.kind {
            EventKind::Damage(damage) => {
                (damage.via == DamageVia::Swing && damage.supporter == NOBODY)
                    || damage.is_landed_only()
            }
            EventKind::Missed(miss) => miss.via == DamageVia::Swing,
            _ => false,
        };
        if swing && positioned.contains(&event.source) {
            swings.entry(event.source).or_default().push(event.t);
        }
    }
    for times in swings.values_mut() {
        times.sort_unstable();
        times.dedup();
    }
    swings
}

fn maps_of(fight: &Fight, tracks: &[Track]) -> Vec<MapBounds> {
    let used: BTreeSet<u32> = tracks
        .iter()
        .flat_map(|track| track.map.iter().copied())
        .collect();
    fight
        .map_bounds
        .iter()
        .filter(|bounds| used.contains(&bounds.ui_map_id))
        .copied()
        .collect()
}

/// `start..end` starting at 0 at the earliest; `None` when it ended before the pull.
fn from_pull_start(start: i32, end: i32) -> Option<(i32, i32)> {
    (end >= 0).then_some((start.max(0), end))
}

/// Player deaths end when the player is alive again; other units stay dead.
fn replay_deaths(fight: &Fight, roster: &Roster) -> Vec<ReplayDeath> {
    let players = deaths(fight).into_iter().map(|death| ReplayDeath {
        actor: death.player,
        t: death.t,
        until: death.dead_until,
    });
    let others = fight
        .events
        .iter()
        .filter(|event| {
            matches!(event.kind, EventKind::Died { unconscious: false })
                && roster
                    .kind(event.target)
                    .is_some_and(|kind| kind != UnitKind::Player)
        })
        .map(|event| ReplayDeath {
            actor: event.target,
            t: event.t.max(0),
            until: None,
        });
    let mut all: Vec<ReplayDeath> = players.chain(others).collect();
    all.sort_by_key(|death| death.t);
    all
}

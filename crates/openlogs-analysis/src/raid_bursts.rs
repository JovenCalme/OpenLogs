use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};

use crate::actors::{ActorId, ActorKind, NOBODY};
use crate::deaths::{Death, deaths};
use crate::fight::{Fight, NO_SPELL, SpellId};
use crate::reports::taken::damage_taken_amount;
use crate::timeline::{credited_as_damage_done, dealt_damage};

pub const RAID_BURST_WINDOW_MS: i32 = 1_500;
pub const RAID_BURST_DEATH_WINDOW_MS: i32 = 3_000;
pub const RAID_BURST_MIN_PLAYERS: usize = 3;
const MAX_RAID_BURSTS: usize = 24;

#[derive(Debug, Clone, PartialEq)]
pub struct RaidBurst {
    pub spell: SpellId,
    pub source: ActorId,
    pub start_ms: i32,
    pub end_ms: i32,
    pub damage: u64,
    pub absorbed: u64,
    pub hits: u32,
    pub players: Vec<ActorId>,
    /// Victims with a recent maximum-health snapshot usable as a denominator.
    pub health_samples: usize,
    /// Per victim, cumulative real damage divided by their latest observed maximum HP.
    pub average_damage_pct: Option<f64>,
    pub max_damage_pct: Option<f64>,
    /// Players with a confirmed death within three seconds of at least one hit in this window.
    pub deaths: Vec<ActorId>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct RaidBursts {
    pub total_bursts: usize,
    pub bursts: Vec<RaidBurst>,
}

#[derive(Default)]
struct BurstWindow {
    start_ms: i32,
    end_ms: i32,
    damage: u64,
    absorbed: u64,
    hits: u32,
    players: BTreeMap<ActorId, BurstVictim>,
}

struct BurstVictim {
    first_hit: i32,
    last_hit: i32,
    damage: u64,
    max_hp: Option<u64>,
}

impl BurstWindow {
    fn push(&mut self, player: ActorId, t: i32, damage: u64, absorbed: u64, max_hp: Option<u64>) {
        if self.hits == 0 {
            self.start_ms = t;
        }
        self.end_ms = t;
        self.damage += damage;
        self.absorbed += absorbed;
        self.hits += 1;
        let victim = self.players.entry(player).or_insert(BurstVictim {
            first_hit: t,
            last_hit: t,
            damage: 0,
            max_hp: None,
        });
        victim.last_hit = t;
        victim.damage += damage;
        victim.max_hp = max_hp.or(victim.max_hp);
    }

    fn finish(
        self,
        (source, spell): (ActorId, SpellId),
        deaths_by_player: &HashMap<ActorId, Vec<i32>>,
    ) -> Option<RaidBurst> {
        if self.players.len() < RAID_BURST_MIN_PLAYERS {
            return None;
        }
        let mut confirmed: Vec<_> = self
            .players
            .iter()
            .filter_map(|(&player, victim)| {
                let deaths = deaths_by_player.get(&player)?;
                let index = deaths.partition_point(|&t| t < victim.first_hit);
                let at = *deaths.get(index)?;
                (at <= victim.last_hit.saturating_add(RAID_BURST_DEATH_WINDOW_MS))
                    .then_some((at, player))
            })
            .collect();
        confirmed.sort_unstable();
        let (health_samples, sum, max) = self
            .players
            .values()
            .filter_map(|victim| {
                victim
                    .max_hp
                    .map(|hp| 100.0 * victim.damage as f64 / hp as f64)
            })
            .fold((0, 0.0, 0.0_f64), |(count, sum, max), pct| {
                (count + 1, sum + pct, max.max(pct))
            });
        Some(RaidBurst {
            spell,
            source,
            start_ms: self.start_ms,
            end_ms: self.end_ms,
            damage: self.damage,
            absorbed: self.absorbed,
            hits: self.hits,
            players: self.players.into_keys().collect(),
            health_samples,
            average_damage_pct: (health_samples > 0).then(|| sum / health_samples as f64),
            max_damage_pct: (health_samples > 0).then_some(max),
            deaths: confirmed.into_iter().map(|(_, player)| player).collect(),
        })
    }
}

/// Groups each hostile source's spell hits into disjoint windows measured from their first hit.
/// Damage and deaths are observations from the log, without attributing responsibility or intent.
pub fn raid_bursts(fight: &Fight) -> RaidBursts {
    raid_bursts_with_deaths(fight, &deaths(fight))
}

/// Reuse the confirmed deaths when a report already has them.
pub fn raid_bursts_with_deaths(fight: &Fight, deaths: &[Death]) -> RaidBursts {
    let end = fight.duration_ms.min(i32::MAX as u64) as i32;
    let mut deaths_by_player: HashMap<ActorId, Vec<i32>> = HashMap::new();
    for death in deaths.iter().filter(|death| death.t <= end) {
        deaths_by_player
            .entry(death.player)
            .or_default()
            .push(death.t);
    }

    let mut windows: HashMap<(ActorId, SpellId), BurstWindow> = HashMap::new();
    let mut recent_health = HashMap::new();
    let mut bursts = Vec::new();
    for (index, hit) in fight.events.iter().enumerate() {
        if let Some(hp) = hit.unit_hp
            && hp.max > 0
            && fight.actors.get(hp.actor).kind == ActorKind::Player
        {
            recent_health.insert(hp.actor, (hit.t, hp.max));
        }
        if hit.t < 0
            || hit.t > end
            || hit.spell == NO_SPELL
            || hit.source == NOBODY
            || fight.actors.get(hit.target).kind != ActorKind::Player
            || (!fight.roster.is_empty() && !fight.roster.contains(&hit.target))
            || fight.target_against_raid(hit)
            || !fight.source_against_raid(hit)
        {
            continue;
        }
        let Some(raw) = dealt_damage(hit).filter(credited_as_damage_done) else {
            continue;
        };
        let Some((amount, absorbed)) =
            damage_taken_amount(fight, index).filter(|&(d, a)| d > 0 || a > 0)
        else {
            continue;
        };
        let damage = amount.saturating_sub(absorbed).saturating_sub(raw.overkill);
        let key = (hit.source, hit.spell);
        let window = windows.entry(key).or_default();
        if hit.t - window.start_ms > RAID_BURST_WINDOW_MS {
            bursts.extend(std::mem::take(window).finish(key, &deaths_by_player));
        }
        let max_hp = recent_health
            .get(&hit.target)
            .filter(|&&(time, _)| hit.t.saturating_sub(time) <= RAID_BURST_WINDOW_MS)
            .map(|&(_, max_hp)| max_hp);
        window.push(hit.target, hit.t, damage, absorbed, max_hp);
    }
    for (key, window) in windows {
        bursts.extend(window.finish(key, &deaths_by_player));
    }

    bursts.sort_unstable_by_key(|burst| {
        (
            Reverse(burst.deaths.len()),
            Reverse(burst.damage),
            burst.start_ms,
            burst.spell,
            burst.source,
        )
    });
    let total_bursts = bursts.len();
    bursts.truncate(MAX_RAID_BURSTS);
    RaidBursts {
        total_bursts,
        bursts,
    }
}

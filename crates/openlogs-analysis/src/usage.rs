use std::collections::{HashMap, HashSet};

use openlogs_gamedata::{
    ConsumableEvent, ConsumableKind, ConsumableList, CooldownCategory, Curated,
};
use openlogs_index::GameFlavor;
use openlogs_parser::AuraAction;

use crate::actors::{ActorId, ActorKind};
use crate::deaths::Death;
use crate::fight::{EventKind, Fight, SpellId};

/// Repeated casts of one cooldown within this window are a single use.
pub const REPEAT_WINDOW_MS: i32 = 5_000;
/// A consumable or defensive used this shortly before a death counts as "used".
pub const RECENT_USE_MS: i32 = 10_000;
const WARLOCK_CLASS_ID: u32 = 9;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConsumableUse {
    pub player: ActorId,
    pub t: i32,
    pub spell: SpellId,
    pub kind: ConsumableKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CooldownUse {
    pub player: ActorId,
    pub t: i32,
    pub spell: SpellId,
    pub category: CooldownCategory,
    pub duration_ms: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DefensiveUse {
    pub player: ActorId,
    pub t: i32,
    pub spell: SpellId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextItem {
    Healthstone,
    HealthPotion,
    /// The player's combat potion while its cooldown runs at the death.
    CombatPotion,
    Defensive(SpellId),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextState {
    Used {
        t: i32,
    },
    OnCooldown {
        used_at: i32,
    },
    Available,
    /// A personal defensive not used once before the death although its cooldown had passed
    /// since the pull started: it would have been ready again.
    NeverUsed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeathContext {
    pub item: ContextItem,
    pub state: ContextState,
    /// The stone or potion whose use sets the state; `None` otherwise.
    pub spell: Option<SpellId>,
}

/// Successful casts by players (directly or through their pets): (time, player, spell).
fn player_casts(fight: &Fight) -> impl Iterator<Item = (i32, ActorId, SpellId)> + '_ {
    fight.events.iter().filter_map(|event| {
        if event.kind != EventKind::CastSuccess {
            return None;
        }
        let player = fight.actors.credited_player(event.source)?;
        Some((event.t, player, event.spell))
    })
}

fn spell_name(fight: &Fight, spell: SpellId) -> &str {
    fight
        .spells
        .get(&spell)
        .map_or("", |info| info.name.as_str())
}

fn spec_of(fight: &Fight, player: ActorId) -> Option<u32> {
    fight.actors.get(player).spec_id
}

pub fn consumable_uses(fight: &Fight, curated: &Curated) -> Vec<ConsumableUse> {
    let Some(list) = consumables_for(fight, curated) else {
        return Vec::new();
    };
    let mut logged = HashSet::new();
    fight
        .events
        .iter()
        .filter_map(|event| {
            let source = event.source;
            let signal = match event.kind {
                EventKind::CastSuccess => ConsumableEvent::Cast,
                EventKind::Heal(heal) if !heal.periodic && source == event.target => {
                    ConsumableEvent::Heal
                }
                EventKind::Energize(_) if source == event.target => ConsumableEvent::Energize,
                EventKind::Aura {
                    action: AuraAction::Applied,
                    ..
                } if source == event.target => ConsumableEvent::Aura,
                _ => return None,
            };
            if fight.actors.get(source).kind != ActorKind::Player {
                return None;
            }
            let (t, spell) = (event.t, event.spell);
            let kind = consumable_kind(fight, curated, list, spell, signal)?;
            if !logged.insert((t, source, spell)) {
                return None;
            }
            Some(ConsumableUse {
                player: source,
                t,
                spell,
                kind,
            })
        })
        .collect()
}

pub(crate) fn consumable_kind(
    fight: &Fight,
    curated: &Curated,
    list: &ConsumableList,
    spell: SpellId,
    signal: ConsumableEvent,
) -> Option<ConsumableKind> {
    let kind = list.kind(spell, spell_name(fight, spell), signal)?;
    // Older retail name patterns can describe an Infinite Realm item too. An
    // explicit retail entry may still identify an ID used in both clients.
    if matches!(fight.flavor, None | Some(GameFlavor::Retail))
        && list.entry(spell).is_none()
        && curated.forever_consumables.entry(spell).is_some()
    {
        return None;
    }
    Some(kind)
}

/// The consumable table of the log's client, without borrowing another client's IDs.
pub fn consumables_for<'a>(fight: &Fight, curated: &'a Curated) -> Option<&'a ConsumableList> {
    match fight.flavor {
        None | Some(GameFlavor::Retail) => Some(&curated.consumables),
        Some(GameFlavor::Forever) => Some(&curated.forever_consumables),
        _ => None,
    }
}

fn consumable_cooldown(list: &ConsumableList, used: &ConsumableUse) -> i32 {
    let seconds = list
        .entry(used.spell)
        .and_then(|entry| entry.cooldown_s)
        .unwrap_or(if used.kind == ConsumableKind::Healthstone {
            list.healthstone_cooldown_s
        } else {
            list.potion_cooldown_s
        });
    i32::try_from(seconds.saturating_mul(1_000)).unwrap_or(i32::MAX)
}

/// The live shared potion cooldown, when it was caused by a different kind of potion.
pub(crate) fn shared_potion_block(
    list: &ConsumableList,
    death: &Death,
    uses: &[ConsumableUse],
    kind: ConsumableKind,
) -> Option<i32> {
    uses.iter()
        .filter(|used| {
            used.player == death.player
                && used.kind != ConsumableKind::Healthstone
                && used.t <= death.t
                && list
                    .entry(used.spell)
                    .and_then(|item| item.shares_potion_cooldown)
                    .unwrap_or(list.shared_potion_cooldown)
                && death.t - used.t < consumable_cooldown(list, used)
        })
        .max_by_key(|used| used.t)
        .filter(|used| used.kind != kind)
        .map(|used| used.t)
}

pub(crate) fn major_cooldowns<'a>(
    fight: &Fight,
    curated: &'a Curated,
) -> &'a openlogs_gamedata::CooldownList {
    match fight.flavor {
        Some(GameFlavor::Forever) => &curated.forever_cooldowns,
        Some(GameFlavor::Titan) => &curated.titan_cooldowns,
        Some(GameFlavor::Pandaria) => &curated.pandaria_cooldowns,
        _ => &curated.cooldowns,
    }
}

/// Buffs can differ from the cast ID. Never reinterpret a known retail-only
/// cast by its shared English name (e.g. Arcane Surge) on other clients.
pub(crate) fn major_buff<'a>(
    fight: &Fight,
    curated: &'a Curated,
    spell: SpellId,
    spec: Option<u32>,
) -> Option<&'a openlogs_gamedata::CooldownSpell> {
    let list = major_cooldowns(fight, curated);
    list.cooldown(spell, spec).or_else(|| {
        if matches!(
            fight.flavor,
            Some(GameFlavor::Forever | GameFlavor::Titan | GameFlavor::Pandaria)
        ) && curated
            .cooldowns
            .cooldowns
            .iter()
            .any(|cd| cd.spell_id == spell)
        {
            return None;
        }
        list.cooldown_named(&fight.spells.get(&spell)?.name, spec)
    })
}

pub fn cooldown_uses(fight: &Fight, curated: &Curated) -> Vec<CooldownUse> {
    let list = major_cooldowns(fight, curated);
    let mut last: HashMap<(ActorId, &str), i32> = HashMap::new();
    let mut uses = Vec::new();
    for (t, player, spell) in player_casts(fight) {
        let Some(entry) = list.cooldown(spell, spec_of(fight, player)) else {
            continue;
        };
        let key = (player, entry.name.as_str());
        if last
            .get(&key)
            .is_some_and(|&previous| t - previous < REPEAT_WINDOW_MS)
        {
            continue;
        }
        last.insert(key, t);
        uses.push(CooldownUse {
            player,
            t,
            spell,
            category: entry.category,
            duration_ms: entry.duration_s * 1_000,
        });
    }
    uses
}

pub fn defensive_uses(fight: &Fight, curated: &Curated) -> Vec<DefensiveUse> {
    player_casts(fight)
        .filter(|&(_, player, spell)| {
            spec_of(fight, player)
                .is_some_and(|spec_id| curated.defensive(spell, spec_id).is_some())
        })
        .map(|(t, player, spell)| DefensiveUse { player, t, spell })
        .collect()
}

fn state(last_use: Option<i32>, death_t: i32, cooldown_ms: i32) -> ContextState {
    match last_use {
        Some(t) if death_t - t <= RECENT_USE_MS => ContextState::Used { t },
        Some(t) if death_t - t < cooldown_ms => ContextState::OnCooldown { used_at: t },
        _ => ContextState::Available,
    }
}

/// Healthstone, health potion, the running combat potion and personal defensives of the dead
/// player at the moment of death.
pub fn death_context(
    fight: &Fight,
    curated: &Curated,
    death: &Death,
    consumables: &[ConsumableUse],
    defensives: &[DefensiveUse],
) -> Vec<DeathContext> {
    let player = death.player;
    let mine = |kind: Option<ConsumableKind>| {
        consumables.iter().filter(move |u| {
            u.player == player && u.t <= death.t && kind.is_none_or(|k| u.kind == k)
        })
    };
    let mut context = Vec::new();

    if let Some(list) = consumables_for(fight, curated) {
        let has_warlock = fight
            .actors
            .players()
            .any(|actor| actor.class() == Some(WARLOCK_CLASS_ID));
        // Stones outlast the warlock who made them: anyone using one shows the raid had them.
        let stones_in_raid = consumables
            .iter()
            .any(|u| u.t <= death.t && u.kind == ConsumableKind::Healthstone);
        if has_warlock || stones_in_raid {
            let last = mine(None)
                .filter(|u| {
                    u.kind == ConsumableKind::Healthstone
                        || list
                            .entry(u.spell)
                            .is_some_and(|c| c.shares_healthstone_cooldown)
                })
                .max_by_key(|u| u.t);
            let (stone_state, spell) = match last {
                Some(u) if u.kind == ConsumableKind::Healthstone => (
                    state(Some(u.t), death.t, consumable_cooldown(list, u)),
                    Some(u.spell),
                ),
                Some(u) if death.t - u.t < consumable_cooldown(list, u) => {
                    (ContextState::OnCooldown { used_at: u.t }, None)
                }
                _ => (ContextState::Available, None),
            };
            context.push(DeathContext {
                item: ContextItem::Healthstone,
                state: stone_state,
                spell,
            });
        }

        let last_health_potion = mine(Some(ConsumableKind::HealthPotion)).max_by_key(|u| u.t);
        let other_block =
            shared_potion_block(list, death, consumables, ConsumableKind::HealthPotion);
        let health_cooldown = last_health_potion.map_or(0, |used| consumable_cooldown(list, used));
        context.push(DeathContext {
            item: ContextItem::HealthPotion,
            state: other_block.map_or_else(
                || state(last_health_potion.map(|u| u.t), death.t, health_cooldown),
                |used_at| ContextState::OnCooldown { used_at },
            ),
            spell: if other_block.is_none() {
                last_health_potion.map(|u| u.spell)
            } else {
                None
            },
        });
        // The combat potion of the current window: shown while its cooldown runs.
        if let Some(potion) = mine(Some(ConsumableKind::CombatPotion))
            .filter(|u| death.t - u.t < consumable_cooldown(list, u))
            .max_by_key(|u| u.t)
            && shared_potion_block(list, death, consumables, ConsumableKind::CombatPotion).is_none()
        {
            context.push(DeathContext {
                item: ContextItem::CombatPotion,
                state: state(Some(potion.t), death.t, consumable_cooldown(list, potion)),
                spell: Some(potion.spell),
            });
        }
    }

    if let Some(spec_id) = spec_of(fight, player) {
        for defensive in curated.defensives_for(spec_id) {
            let uses: Vec<i32> = defensives
                .iter()
                .filter(|u| u.player == player && u.spell == defensive.spell_id)
                .map(|u| u.t)
                .collect();
            if !defensive.baseline && uses.is_empty() {
                continue;
            }
            let last = uses.into_iter().filter(|&t| t <= death.t).max();
            let cooldown = defensive.cooldown_s as i32 * 1_000;
            let at_death = match last {
                // Not once before the death, although it would have been ready again by now.
                None if death.t >= cooldown => ContextState::NeverUsed,
                // A shield is cast on cooldown: while its cooldown runs it was spent, not held back.
                Some(t) if defensive.shield && death.t - t < cooldown => ContextState::Used { t },
                last => state(last, death.t, cooldown),
            };
            context.push(DeathContext {
                item: ContextItem::Defensive(defensive.spell_id),
                state: at_death,
                spell: None,
            });
        }
    }
    context
}

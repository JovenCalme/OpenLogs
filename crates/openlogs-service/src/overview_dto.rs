use std::collections::BTreeMap;

use openlogs_analysis::{
    ActorId, ContextItem, ContextState, Death, DeathContext, Fight, Hit, NO_SPELL, PhaseKind,
    QuickOverview, SpellId, consumables_for, listed_player,
};
use openlogs_gamedata::{ConsumableKind, CooldownCategory, Curated, Role};
use serde::Serialize;

use crate::preparation_dto::{PreparationPullDto, preparation};
use crate::refs::name_of;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickOverviewDto {
    pub kpis: KpisDto,
    pub timeline: TimelineDto,
    /// Roster players plus anyone referenced by deaths, consumables or cooldowns.
    pub players: Vec<PlayerRef>,
    /// Names of every spell the overview references (0 = melee is not included).
    pub spells: BTreeMap<SpellId, SpellRef>,
    /// Spell IDs on logged events from boss units, including instant and periodic effects.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub boss_spell_ids: Vec<SpellId>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub encounter_spell_sources: Vec<EncounterSpellSourceDto>,
    pub deaths: Vec<DeathDto>,
    pub consumables: Vec<ConsumableDto>,
    pub cooldowns: Vec<CooldownDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub preparation: Vec<PreparationPullDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EncounterSpellSourceDto {
    pub encounter_id: u32,
    pub npc_id: u32,
    pub name: String,
    pub spell_ids: Vec<SpellId>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KpisDto {
    pub players: u32,
    pub duration_ms: u64,
    pub raid_damage: u64,
    pub raid_dps: f64,
    pub deaths: u32,
    pub first_death_ms: Option<i32>,
    pub combat_potions: u32,
    pub players_without_combat_potion: u32,
    pub healthstones: u32,
    pub health_potions: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineDto {
    pub boss_hp_step_ms: u32,
    pub boss_hp: Vec<Option<f32>>,
    pub dps_step_ms: u32,
    pub raid_dps: Vec<f64>,
    pub phases: Vec<PhaseDto>,
    /// Whole-pull markers, whatever the range.
    pub markers: MarkersDto,
    /// The whole pull's duration: `kpis.durationMs` follows the range.
    pub duration_ms: u64,
    /// The death the analysis ends at; `None` when no cutoff is set, the pull has fewer deaths
    /// or the death falls in its last millisecond (nothing is cut).
    pub cutoff_ms: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeathMarkerDto {
    pub t: i32,
    pub player: ActorId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LustMarkerDto {
    pub t: i32,
    pub player: ActorId,
    pub spell_id: SpellId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastMarkerDto {
    pub t: i32,
    pub spell_id: SpellId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirstHitDto {
    pub t: i32,
    pub player: ActorId,
    pub target_name: String,
    pub spell_id: SpellId,
    pub pet: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkersDto {
    pub deaths: Vec<DeathMarkerDto>,
    pub bloodlust: Vec<LustMarkerDto>,
    pub first_hit: Option<FirstHitDto>,
    pub boss_casts: Vec<CastMarkerDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PhaseKindDto {
    Boss,
    Intermission,
    Trash,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseDto {
    pub kind: PhaseKindDto,
    pub number: u32,
    pub start_ms: u32,
    pub end_ms: u32,
    /// From a phase config or a run's boss; `None` for detected phases and trash.
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerRef {
    pub actor_id: ActorId,
    pub name: String,
    pub spec_id: Option<u32>,
    /// E.g. "Arcane Mage"; `None` without a known spec.
    pub spec_name: Option<String>,
    /// Icon name of the spec; `None` without a known spec.
    pub spec_icon: Option<String>,
    pub class_id: Option<u32>,
    pub class_token: Option<String>,
    pub role: Option<Role>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SpellRef {
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeathDto {
    pub player: ActorId,
    pub player_name: String,
    pub t: i32,
    pub killing_blow: Option<HitDto>,
    pub damage_last_5s: Vec<AbilityAmountDto>,
    pub damage_taken_5s: u64,
    pub healing_taken_5s: u64,
    pub hp_before_pct: Option<f32>,
    pub resurrected_at: Option<i32>,
    pub dead_until: Option<i32>,
    pub context: Vec<ContextDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HitDto {
    pub t: i32,
    /// 0 = melee.
    pub spell_id: SpellId,
    /// `None` for environmental or source-less damage.
    pub source_name: Option<String>,
    pub amount: u64,
    pub overkill: u64,
    /// Falling, lava, drowning and other world damage.
    pub environmental: bool,
    /// A damage-over-time tick: without a source it reads "Debuff".
    pub periodic: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AbilityAmountDto {
    pub spell_id: SpellId,
    pub amount: u64,
    /// World damage, kept apart from melee (both spell 0).
    pub environmental: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ContextItemDto {
    Healthstone,
    HealthPotion,
    /// The player's combat potion while its cooldown runs at the death.
    CombatPotion,
    Defensive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ContextStateDto {
    Used,
    OnCooldown,
    Available,
    /// A personal defensive not used once before the death although it would have been ready again.
    NeverUsed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextDto {
    pub item: ContextItemDto,
    /// Spell for name and icon: the stone or potion used, else the item's representative spell.
    pub spell_id: SpellId,
    pub state: ContextStateDto,
    /// Time of the use for `used` and `on_cooldown`.
    pub t: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsumableDto {
    pub player: ActorId,
    pub t: i32,
    pub spell_id: SpellId,
    pub kind: ConsumableKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CooldownDto {
    pub player: ActorId,
    pub t: i32,
    pub spell_id: SpellId,
    pub category: CooldownCategory,
    pub duration_ms: u32,
}

/// The spell of the observed use. Retail keeps its historical category representative;
/// an unobserved Forever consumable has no spell ID.
fn consumable_spell(
    fight: &Fight,
    curated: &Curated,
    spells: &mut BTreeMap<SpellId, SpellRef>,
    kind: ConsumableKind,
    used: Option<SpellId>,
) -> SpellId {
    let Some(list) = consumables_for(fight, curated) else {
        return NO_SPELL;
    };
    let item = match used {
        Some(id) => list.entry(id),
        None if matches!(
            fight.flavor,
            None | Some(openlogs_index::GameFlavor::Retail)
        ) =>
        {
            list.consumables.iter().find(|item| item.kind == kind)
        }
        None => None,
    };
    let id = used
        .or_else(|| item.map(|item| item.spell_id))
        .unwrap_or(NO_SPELL);
    note_spell(
        fight,
        spells,
        id,
        item.map_or("", |item| item.name.as_str()),
    );
    id
}

pub(crate) fn note_spell(
    fight: &Fight,
    spells: &mut BTreeMap<SpellId, SpellRef>,
    id: SpellId,
    fallback: &str,
) {
    if id == NO_SPELL {
        return;
    }
    let name = fight
        .spells
        .get(&id)
        .map_or_else(|| fallback.to_string(), |info| info.name.clone());
    spells.entry(id).or_insert(SpellRef { name });
}

/// The death context without absorb shields: the overview's death list and the player page's
/// death sentence do not show rotational shields; only the death recap lists them.
pub(crate) fn without_shields(curated: &Curated, context: &[DeathContext]) -> Vec<DeathContext> {
    context
        .iter()
        .filter(|c| !matches!(c.item, ContextItem::Defensive(id) if curated.is_shield(id)))
        .copied()
        .collect()
}

/// The death context for the UI, noting every spell it references in `spells`.
pub(crate) fn context_dtos(
    fight: &Fight,
    curated: &Curated,
    context: &[DeathContext],
    spells: &mut BTreeMap<SpellId, SpellRef>,
) -> Vec<ContextDto> {
    context
        .iter()
        .map(|entry| {
            let (item, spell_id) = match entry.item {
                ContextItem::Healthstone => (
                    ContextItemDto::Healthstone,
                    consumable_spell(
                        fight,
                        curated,
                        spells,
                        ConsumableKind::Healthstone,
                        entry.spell,
                    ),
                ),
                ContextItem::HealthPotion => (
                    ContextItemDto::HealthPotion,
                    consumable_spell(
                        fight,
                        curated,
                        spells,
                        ConsumableKind::HealthPotion,
                        entry.spell,
                    ),
                ),
                ContextItem::CombatPotion => (
                    ContextItemDto::CombatPotion,
                    consumable_spell(
                        fight,
                        curated,
                        spells,
                        ConsumableKind::CombatPotion,
                        entry.spell,
                    ),
                ),
                ContextItem::Defensive(id) => {
                    let name = curated
                        .defensives
                        .defensives
                        .iter()
                        .find(|d| d.spell_id == id)
                        .map_or(String::new(), |d| d.name.clone());
                    note_spell(fight, spells, id, &name);
                    (ContextItemDto::Defensive, id)
                }
            };
            let (state, t) = match entry.state {
                ContextState::Used { t } => (ContextStateDto::Used, Some(t)),
                ContextState::OnCooldown { used_at } => {
                    (ContextStateDto::OnCooldown, Some(used_at))
                }
                ContextState::Available => (ContextStateDto::Available, None),
                ContextState::NeverUsed => (ContextStateDto::NeverUsed, None),
            };
            ContextDto {
                item,
                spell_id,
                state,
                t,
            }
        })
        .collect()
}

pub(crate) fn hit_dto(
    fight: &Fight,
    spells: &mut BTreeMap<SpellId, SpellRef>,
    hit: &Hit,
) -> HitDto {
    note_spell(fight, spells, hit.spell, "");
    HitDto {
        t: hit.t,
        spell_id: hit.spell,
        source_name: name_of(fight, hit.source),
        amount: hit.amount,
        overkill: hit.overkill,
        environmental: hit.environmental,
        periodic: hit.periodic,
    }
}

/// One death with its context, noting every spell it references in `spells`.
pub fn death_dto(
    fight: &Fight,
    curated: &Curated,
    death: &Death,
    context: &[DeathContext],
    spells: &mut BTreeMap<SpellId, SpellRef>,
) -> DeathDto {
    let killing_blow = death.killing_blow.map(|hit| hit_dto(fight, spells, &hit));
    let damage_last_5s = death
        .damage_last_5s
        .iter()
        .map(|a| {
            note_spell(fight, spells, a.spell, "");
            AbilityAmountDto {
                spell_id: a.spell,
                amount: a.amount,
                environmental: a.environmental,
            }
        })
        .collect();
    let context = context_dtos(fight, curated, context, spells);
    DeathDto {
        player: death.player,
        player_name: name_of(fight, death.player).unwrap_or_default(),
        t: death.t,
        killing_blow,
        damage_last_5s,
        damage_taken_5s: death.damage_taken_5s,
        healing_taken_5s: death.healing_taken_5s,
        hp_before_pct: death.hp_5s_before_pct,
        resurrected_at: death.resurrected_at,
        dead_until: death.dead_until,
        context,
    }
}

pub fn quick_overview_dto(
    fight: &Fight,
    curated: &Curated,
    overview: &QuickOverview,
    cut_ms: Option<i32>,
) -> QuickOverviewDto {
    let mut spells: BTreeMap<SpellId, SpellRef> = BTreeMap::new();

    let deaths = overview
        .deaths
        .iter()
        .map(|report| {
            death_dto(
                fight,
                curated,
                &report.death,
                &without_shields(curated, &report.context),
                &mut spells,
            )
        })
        .collect();

    let consumables: Vec<ConsumableDto> = overview
        .consumables
        .iter()
        .map(|u| {
            note_spell(fight, &mut spells, u.spell, "");
            ConsumableDto {
                player: u.player,
                t: u.t,
                spell_id: u.spell,
                kind: u.kind,
            }
        })
        .collect();
    let cooldowns: Vec<CooldownDto> = overview
        .cooldowns
        .iter()
        .map(|u| {
            note_spell(fight, &mut spells, u.spell, "");
            CooldownDto {
                player: u.player,
                t: u.t,
                spell_id: u.spell,
                category: u.category,
                duration_ms: u.duration_ms,
            }
        })
        .collect();

    let m = &overview.timeline.markers;
    let mut player_ids: Vec<ActorId> = fight
        .actors
        .players()
        .filter(|p| listed_player(fight, p.id))
        .map(|p| p.id)
        .collect();
    for id in overview
        .deaths
        .iter()
        .map(|d| d.death.player)
        .chain(overview.consumables.iter().map(|u| u.player))
        .chain(overview.cooldowns.iter().map(|u| u.player))
        // Markers cover the whole pull, so their players may be missing from the range lists.
        .chain(
            overview
                .timeline
                .markers
                .deaths
                .iter()
                .map(|&(_, player)| player),
        )
        .chain(
            overview
                .timeline
                .markers
                .bloodlust
                .iter()
                .map(|&(_, player, _)| player),
        )
        .chain(m.first_hit.iter().map(|hit| hit.player))
    {
        if !player_ids.contains(&id) {
            player_ids.push(id);
        }
    }
    let preparation: Vec<_> = preparation(fight, &player_ids).into_iter().collect();
    for player in preparation.iter().flat_map(|pull| &pull.players) {
        if !player_ids.contains(&player.player) {
            player_ids.push(player.player);
        }
    }
    let players = player_ids
        .into_iter()
        .map(|id| player_ref(fight, id))
        .collect();

    let k = &overview.kpis;
    for &(_, _, spell) in &m.bloodlust {
        note_spell(fight, &mut spells, spell, "");
    }
    for &spell in &overview.boss_spell_ids {
        note_spell(fight, &mut spells, spell, "");
    }
    let encounter_spell_sources = overview
        .encounter_spell_sources
        .iter()
        .map(|source| {
            for &spell in &source.spell_ids {
                note_spell(fight, &mut spells, spell, "");
            }
            EncounterSpellSourceDto {
                encounter_id: source.encounter_id,
                npc_id: source.npc_id,
                name: source.name.clone(),
                spell_ids: source.spell_ids.clone(),
            }
        })
        .collect();
    let first_hit = m.first_hit.map(|hit| {
        note_spell(fight, &mut spells, hit.spell, "");
        FirstHitDto {
            t: hit.t,
            player: hit.player,
            target_name: name_of(fight, hit.target).unwrap_or_default(),
            spell_id: hit.spell,
            pet: hit.pet,
        }
    });
    let markers = MarkersDto {
        deaths: m
            .deaths
            .iter()
            .map(|&(t, player)| DeathMarkerDto { t, player })
            .collect(),
        bloodlust: m
            .bloodlust
            .iter()
            .map(|&(t, player, spell_id)| LustMarkerDto {
                t,
                player,
                spell_id,
            })
            .collect(),
        first_hit,
        boss_casts: m
            .boss_casts
            .iter()
            .map(|&(t, spell_id)| CastMarkerDto { t, spell_id })
            .collect(),
    };
    QuickOverviewDto {
        boss_spell_ids: overview.boss_spell_ids.clone(),
        encounter_spell_sources,
        kpis: KpisDto {
            players: k.players,
            duration_ms: k.duration_ms,
            raid_damage: k.raid_damage,
            raid_dps: k.raid_dps,
            deaths: k.deaths,
            first_death_ms: k.first_death_ms,
            combat_potions: k.combat_potions,
            players_without_combat_potion: k.players_without_combat_potion,
            healthstones: k.healthstones,
            health_potions: k.health_potions,
        },
        timeline: TimelineDto {
            boss_hp_step_ms: overview.timeline.boss_hp_step_ms,
            boss_hp: overview.timeline.boss_hp.clone(),
            dps_step_ms: overview.timeline.dps_step_ms,
            raid_dps: overview.timeline.raid_dps.clone(),
            phases: overview
                .timeline
                .phases
                .iter()
                .map(|p| PhaseDto {
                    kind: match p.kind {
                        PhaseKind::Boss => PhaseKindDto::Boss,
                        PhaseKind::Intermission => PhaseKindDto::Intermission,
                        PhaseKind::Trash => PhaseKindDto::Trash,
                    },
                    number: p.number,
                    start_ms: p.start_ms,
                    end_ms: p.end_ms,
                    name: p.name.clone(),
                })
                .collect(),
            markers,
            duration_ms: fight.duration_ms,
            cutoff_ms: cut_ms.filter(|&t| i64::from(t) + 1 < fight.duration_ms as i64),
        },
        players,
        spells,
        deaths,
        consumables,
        cooldowns,
        preparation,
    }
}

/// Name, class, spec and role of an actor for the UI.
pub fn player_ref(fight: &Fight, id: ActorId) -> PlayerRef {
    let actor = fight.actors.get(id);
    let spec = actor.shown_spec();
    let class = actor.class().and_then(openlogs_gamedata::class);
    PlayerRef {
        actor_id: id,
        name: name_of(fight, id).unwrap_or_default(),
        spec_id: actor.display_spec_id(),
        spec_name: crate::player_dto::spec_name(fight, id),
        spec_icon: spec.map(|s| s.icon.to_string()),
        class_id: class.map(|c| c.id),
        class_token: class.map(|c| c.token.clone()),
        role: spec
            .map(|s| s.role)
            .or_else(|| openlogs_analysis::classic_talent_role(fight, id)),
    }
}

#[cfg(test)]
mod tests {
    use openlogs_analysis::{
        Actors, Attribution, DamageVia, Event, EventKind, NOBODY, ReportFilter, SpellInfo,
    };

    use super::*;
    use crate::test_fight::{HOSTILE_FLAGS, PET_FLAGS, PLAYER_FLAGS, damage_event, fight, unit};

    fn death_of(player: ActorId, t: i32) -> Death {
        Death {
            player,
            t,
            life_start_ms: 0,
            last_full_hp_ms: None,
            killing_blow: None,
            damage_last_5s: Vec::new(),
            damage_taken_5s: 0,
            healing_taken_5s: 0,
            hp_5s_before_pct: None,
            resurrected_at: None,
            resurrected_by: None,
            dead_until: None,
            lethal_burst: None,
        }
    }

    #[test]
    fn forever_context_without_an_observed_use_has_no_representative_spells() {
        let mut actors = Actors::new();
        let _ = unit(&mut actors, "Player-1", "Raider", PLAYER_FLAGS);
        let mut fight = fight(actors, Vec::new());
        fight.flavor = Some(openlogs_index::GameFlavor::Forever);
        let curated = Curated::bundled();
        let context: Vec<_> = [
            ContextItem::HealthPotion,
            ContextItem::CombatPotion,
            ContextItem::Healthstone,
        ]
        .map(|item| DeathContext {
            item,
            state: ContextState::Available,
            spell: None,
        })
        .to_vec();
        let mut spells = BTreeMap::new();
        let rows = context_dtos(&fight, &curated, &context, &mut spells);
        assert!(rows.iter().all(|row| row.spell_id == NO_SPELL));
        assert!(spells.is_empty());

        fight.spells.insert(
            11732,
            SpellInfo {
                name: "特效治疗石".into(),
                school: 1,
            },
        );
        let used = DeathContext {
            state: ContextState::Used { t: 1_000 },
            spell: Some(11732),
            ..context[2]
        };
        let rows = context_dtos(&fight, &curated, &[used], &mut spells);
        assert_eq!(rows[0].spell_id, 11732);
        assert_eq!(spells[&11732].name, "特效治疗石");
    }

    #[test]
    fn opening_hit_records_the_first_direct_hit_and_credits_its_pet_owner() {
        let mut actors = Actors::new();
        let hunter = unit(&mut actors, "Player-1", "Hunter", PLAYER_FLAGS);
        let pet = unit(&mut actors, "Pet-1", "Hound", PET_FLAGS);
        let boss = unit(
            &mut actors,
            "Creature-0-1-1-1-12-0000000001",
            "Boss",
            HOSTILE_FLAGS,
        );
        actors.set_owner(pet, hunter);

        let mut periodic = damage_event(120, hunter, boss, 10, 100, NOBODY);
        if let EventKind::Damage(damage) = &mut periodic.kind {
            damage.via = DamageVia::Periodic;
        }
        let mut fight = fight(
            actors,
            vec![
                damage_event(-20, hunter, boss, 9, 100, NOBODY),
                periodic,
                damage_event(200, hunter, boss, 11, 100, hunter),
                damage_event(300, pet, boss, 12, 100, NOBODY),
                damage_event(400, hunter, boss, 13, 100, NOBODY),
            ],
        );
        fight.spells.insert(
            12,
            SpellInfo {
                name: "Bite".into(),
                school: 1,
            },
        );
        let curated = Curated::bundled();
        let overview = openlogs_analysis::quick_overview(&fight, &curated);
        let dto = quick_overview_dto(&fight, &curated, &overview, None);

        assert_eq!(
            dto.timeline.markers.first_hit,
            Some(FirstHitDto {
                t: 300,
                player: hunter,
                target_name: "Boss".into(),
                spell_id: 12,
                pet: true,
            })
        );
        assert_eq!(dto.spells[&12].name, "Bite");
        assert!(dto.players.iter().any(|player| player.actor_id == hunter));
    }

    #[test]
    fn a_retail_player_ref_keeps_its_spec() {
        let mut actors = Actors::new();
        let mage = unit(&mut actors, "Player-1", "Faelan-Emberfall-EU", PLAYER_FLAGS);
        actors.set_spec(mage, 62);
        let player = player_ref(&fight(actors, Vec::new()), mage);
        let arcane = openlogs_gamedata::spec(62).unwrap();
        assert_eq!(
            (
                player.spec_name.as_deref(),
                player.spec_icon.as_deref(),
                player.role,
                player.class_id
            ),
            (
                Some("Arcane Mage"),
                Some(arcane.icon.as_str()),
                Some(Role::Damage),
                Some(8)
            )
        );
    }

    #[test]
    fn death_context_names_each_spell_from_the_log_or_the_curated_lists() {
        let mut actors = Actors::new();
        let mage = unit(&mut actors, "Player-1", "Faelan-Emberfall-EU", PLAYER_FLAGS);
        actors.set_spec(mage, 62);
        let mut fight = fight(actors, Vec::new());
        // A newer tier's healthstone, matched by its name pattern and not in the curated list.
        let ancient_healthstone = 1_400_001;
        for (id, name) in [
            (1236994, "Potion of Recklessness"),
            (ancient_healthstone, "Ancient Healthstone"),
        ] {
            fight.spells.insert(
                id,
                SpellInfo {
                    name: name.into(),
                    school: 1,
                },
            );
        }
        let entry = |item, state, spell| DeathContext { item, state, spell };
        let prismatic_barrier = entry(
            ContextItem::Defensive(235450),
            ContextState::Used { t: 40_000 },
            None,
        );
        let context = [
            entry(
                ContextItem::Defensive(414658),
                ContextState::NeverUsed,
                None,
            ),
            entry(ContextItem::HealthPotion, ContextState::Available, None),
            entry(
                ContextItem::CombatPotion,
                ContextState::OnCooldown { used_at: 30_000 },
                Some(1236994),
            ),
            entry(
                ContextItem::Healthstone,
                ContextState::Used { t: 41_000 },
                Some(ancient_healthstone),
            ),
            prismatic_barrier,
        ];
        let curated = Curated::bundled();
        let shown = without_shields(&curated, &context);
        assert_eq!(shown, context[..4], "the overview leaves the shield out");

        let mut spells = BTreeMap::new();
        let dto = death_dto(
            &fight,
            &curated,
            &death_of(mage, 45_000),
            &shown,
            &mut spells,
        );
        let rows: Vec<_> = dto
            .context
            .iter()
            .map(|c| (c.item, c.state, c.t, spells[&c.spell_id].name.as_str()))
            .collect();
        let representative_potion = curated
            .consumables
            .consumables
            .iter()
            .find(|c| c.kind == ConsumableKind::HealthPotion)
            .map(|c| c.name.as_str());
        assert_eq!(
            rows,
            [
                (
                    ContextItemDto::Defensive,
                    ContextStateDto::NeverUsed,
                    None,
                    "Ice Cold"
                ),
                (
                    ContextItemDto::HealthPotion,
                    ContextStateDto::Available,
                    None,
                    representative_potion.unwrap()
                ),
                (
                    ContextItemDto::CombatPotion,
                    ContextStateDto::OnCooldown,
                    Some(30_000),
                    "Potion of Recklessness"
                ),
                (
                    ContextItemDto::Healthstone,
                    ContextStateDto::Used,
                    Some(41_000),
                    "Ancient Healthstone"
                ),
            ]
        );
    }

    #[test]
    fn a_death_in_the_pulls_last_millisecond_cuts_nothing() {
        let mut actors = Actors::new();
        let raider = unit(&mut actors, "Player-1", "Raider1", PLAYER_FLAGS);
        let cutoff_of = |t: i32| {
            let died = Event {
                t,
                source: NOBODY,
                target: raider,
                spell: 0,
                kind: EventKind::Died { unconscious: false },
                source_logged_hostile: false,
                target_logged_hostile: false,
                source_logged_raid_vehicle: false,
                unit_hp: None,
            };
            let pull = fight(actors.clone(), vec![died]);
            let curated = Curated::bundled();
            let overview = openlogs_analysis::quick_overview_in(
                &pull,
                &curated,
                &ReportFilter::whole(Attribution::Augmented),
            );
            quick_overview_dto(&pull, &curated, &overview, Some(t))
                .timeline
                .cutoff_ms
        };
        assert_eq!(cutoff_of(19_998), Some(19_998));
        assert_eq!(cutoff_of(19_999), None);
    }
}

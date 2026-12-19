use std::collections::BTreeMap;

use openlogs_analysis::{
    ActorId, AuraCategory, EffectAnchorAt, EffectInstance, Fight, HealthTrack, PhaseKind, Replay,
    ReplayAura, ReplayCast, ReplayCastOutcome, ReplayDeath, ReplayUnit, SpellId, StackChange,
    Track, UnitKind,
};
use openlogs_gamedata::{ArenaFrame, EffectCategory, EffectDirection, EffectKind, EffectShape};
use openlogs_index::MapBounds;
use serde::Serialize;

use crate::overview_dto::{PhaseDto, PhaseKindDto, PlayerRef, SpellRef};
use crate::refs::{Refs, shown};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayDto {
    pub encounter_id: u32,
    pub instance_id: u32,
    pub difficulty: u32,
    pub advanced_logging: bool,
    pub duration_ms: u64,
    pub roster: Vec<PlayerRef>,
    pub spells: BTreeMap<SpellId, SpellRef>,
    pub units: Vec<ReplayUnitDto>,
    pub tracks: Vec<TrackDto>,
    pub health: Vec<HealthTrackDto>,
    pub power: Vec<PowerTrackDto>,
    pub targets: Vec<TargetTrackDto>,
    pub casts: Vec<ReplayCastDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub swings: Vec<ReplaySwingTrackDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub weapon_hits: Vec<ReplayWeaponHitDto>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub spell_impacts: Vec<ReplaySpellImpactTrackDto>,
    pub auras: Vec<ReplayAuraDto>,
    pub raid_markers: Vec<RaidMarkerDto>,
    pub world_markers: Vec<WorldMarkerDto>,
    pub effects: Vec<EffectDto>,
    pub phases: Vec<PhaseDto>,
    pub deaths: Vec<ReplayDeathDto>,
    pub maps: Vec<MapBoundsDto>,
    pub arena_frame: Option<ArenaFrameDto>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerTrackDto {
    pub actor: ActorId,
    pub power_type: i32,
    pub t: Vec<i32>,
    pub current: Vec<i64>,
    pub max: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetTrackDto {
    pub actor: ActorId,
    pub t: Vec<i32>,
    pub target: Vec<ActorId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaySwingTrackDto {
    pub actor: ActorId,
    pub t: Vec<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum UnitKindDto {
    Player,
    Pet,
    Boss,
    Add,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayUnitDto {
    pub actor: ActorId,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub npc_id: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vehicle_parent: Option<ActorId>,
    pub name: String,
    pub kind: UnitKindDto,
    pub spec_id: Option<u32>,
    pub spec_icon: Option<String>,
    pub class_id: Option<u32>,
    pub owner: Option<ActorId>,
    pub add_number: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackDto {
    pub actor: ActorId,
    pub t: Vec<i32>,
    pub x: Vec<f32>,
    pub y: Vec<f32>,
    pub facing: Vec<f32>,
    pub map: Vec<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapBoundsDto {
    pub ui_map_id: u32,
    pub min_x: f32,
    pub max_x: f32,
    pub min_y: f32,
    pub max_y: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaFrameDto {
    pub ui_map_id: u32,
    pub x: f32,
    pub y: f32,
    pub size_yd: f32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthTrackDto {
    pub actor: ActorId,
    pub t: Vec<i32>,
    pub current: Vec<u64>,
    pub max: Vec<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ReplayCastOutcomeDto {
    Completed,
    Interrupted,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayCastDto {
    pub caster: ActorId,
    pub spell_id: SpellId,
    pub target: Option<ActorId>,
    pub start_ms: i32,
    pub end_ms: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub launch_ms: Option<i32>,
    pub outcome: ReplayCastOutcomeDto,
    pub school: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ReplayWeaponHitDto {
    pub t: i32,
    pub source: ActorId,
    pub target: ActorId,
    pub ranged: bool,
    pub missed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaySpellImpactTrackDto {
    pub source: ActorId,
    pub spell_id: SpellId,
    pub school: u32,
    pub periodic: bool,
    pub helpful: bool,
    pub t: Vec<i32>,
    pub target: Vec<ActorId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StackChangeDto {
    pub t: i32,
    pub stacks: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AuraCategoryDto {
    Encounter,
    CrowdControl,
    Amp,
    Cooldown,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayAuraDto {
    pub target: ActorId,
    pub source: ActorId,
    pub spell_id: SpellId,
    pub buff: bool,
    pub start_ms: i32,
    pub end_ms: i32,
    pub stacks: Vec<StackChangeDto>,
    pub raid_frame: Option<u8>,
    pub category: AuraCategoryDto,
    pub source_player: Option<ActorId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaidMarkerDto {
    pub actor: ActorId,
    pub marker: u8,
    pub start_ms: i32,
    pub end_ms: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldMarkerDto {
    pub marker: u8,
    pub x: f32,
    pub y: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ui_map_id: Option<u32>,
    pub start_ms: i32,
    pub end_ms: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EffectKindDto {
    Beneficial,
    Harmful,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EffectCategoryDto {
    RaidCd,
    Heal,
    BossMechanic,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum EffectAnchorDto {
    Ground {
        x: f32,
        y: f32,
        #[serde(skip_serializing_if = "Option::is_none")]
        ui_map_id: Option<u32>,
    },
    Unit {
        actor: ActorId,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum EffectShapeDto {
    Circle,
    Cone { angle_deg: f32 },
    Line { width_yd: f32 },
    Annulus { inner_radius_yd: f32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AffectedSpanDto {
    pub actor: ActorId,
    pub start_ms: i32,
    pub end_ms: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectDto {
    pub name: String,
    pub spell_id: SpellId,
    pub caster: ActorId,
    pub target: Option<ActorId>,
    pub anchor: Option<EffectAnchorDto>,
    pub radius_yd: f32,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub hit_spell_ids: Vec<SpellId>,
    pub shape: EffectShapeDto,
    pub facing: Option<f32>,
    pub tracks_facing: bool,
    pub ends_with_impact: bool,
    pub start_ms: i32,
    pub end_ms: i32,
    pub estimated: bool,
    pub kind: EffectKindDto,
    pub category: EffectCategoryDto,
    pub tick_window_ms: u32,
    pub affected: Vec<AffectedSpanDto>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayDeathDto {
    pub actor: ActorId,
    pub t: i32,
    pub until: Option<i32>,
}

/// Rounds to 0.01: shorter numbers keep the bundle small.
fn centi(value: f32) -> f32 {
    (value * 100.0).round() / 100.0
}

pub fn replay_dto(fight: &Fight, replay: &Replay, advanced_logging: bool) -> ReplayDto {
    let mut refs = Refs::default();
    for unit in replay.units.iter().filter(|u| u.kind == UnitKind::Player) {
        refs.player(unit.actor);
    }
    let casts = replay
        .casts
        .iter()
        .map(|cast| cast_dto(fight, &mut refs, cast))
        .collect();
    let auras = replay
        .auras
        .iter()
        .map(|aura| aura_dto(fight, &mut refs, aura))
        .collect();
    let effects = replay
        .effects
        .iter()
        .map(|effect| effect_dto(fight, &mut refs, effect))
        .collect();
    let spell_impacts = replay
        .spell_impacts
        .iter()
        .map(|track| ReplaySpellImpactTrackDto {
            source: track.source,
            spell_id: refs.spell(fight, track.spell),
            school: track.school,
            periodic: track.periodic,
            helpful: track.helpful,
            t: track.t.clone(),
            target: track.target.clone(),
        })
        .collect();
    let (roster, spells) = refs.finish(fight);
    ReplayDto {
        encounter_id: fight.encounter_id,
        instance_id: fight.instance_id,
        difficulty: fight.difficulty,
        advanced_logging,
        duration_ms: replay.duration_ms,
        roster,
        spells,
        units: replay.units.iter().map(|u| unit_dto(fight, u)).collect(),
        tracks: replay.tracks.iter().map(track_dto).collect(),
        health: replay.health.iter().map(health_dto).collect(),
        power: replay
            .power
            .iter()
            .map(|track| PowerTrackDto {
                actor: track.actor,
                power_type: track.power_type,
                t: track.t.clone(),
                current: track.current.clone(),
                max: track.max.clone(),
            })
            .collect(),
        targets: replay
            .targets
            .iter()
            .map(|track| TargetTrackDto {
                actor: track.actor,
                t: track.t.clone(),
                target: track.target.clone(),
            })
            .collect(),
        casts,
        swings: replay
            .swings
            .iter()
            .map(|(&actor, t)| ReplaySwingTrackDto {
                actor,
                t: t.clone(),
            })
            .collect(),
        auras,
        spell_impacts,
        weapon_hits: replay
            .weapon_hits
            .iter()
            .map(|hit| ReplayWeaponHitDto {
                t: hit.t,
                source: hit.source,
                target: hit.target,
                ranged: hit.ranged,
                missed: hit.missed,
            })
            .collect(),
        raid_markers: replay
            .raid_markers
            .iter()
            .map(|m| RaidMarkerDto {
                actor: m.actor,
                marker: m.marker,
                start_ms: m.start_ms,
                end_ms: m.end_ms,
            })
            .collect(),
        world_markers: replay
            .world_markers
            .iter()
            .map(|m| WorldMarkerDto {
                marker: m.marker,
                x: centi(m.x),
                y: centi(m.y),
                ui_map_id: m.ui_map_id,
                start_ms: m.start_ms,
                end_ms: m.end_ms,
            })
            .collect(),
        effects,
        phases: replay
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
        deaths: replay.deaths.iter().map(death_dto).collect(),
        maps: replay.maps.iter().map(map_bounds_dto).collect(),
        arena_frame: replay.arena_frame.as_ref().map(arena_frame_dto),
    }
}

fn unit_dto(fight: &Fight, unit: &ReplayUnit) -> ReplayUnitDto {
    let actor = fight.actors.get(unit.actor);
    let npc_id = actor.npc_id().or_else(|| {
        // Replay model lookup can use a Pet GUID's template ID. Keep the
        // existing NPC identity used by combat reports unchanged.
        let mut parts = actor.guid.strip_prefix("Pet-")?.split('-');
        let id = parts.nth(4)?.parse().ok().filter(|&id| id != 0)?;
        let spawn = parts.next()?;
        (!spawn.is_empty() && parts.next().is_none()).then_some(id)
    });
    ReplayUnitDto {
        actor: unit.actor,
        npc_id,
        vehicle_parent: (fight.flavor == Some(openlogs_index::GameFlavor::Titan)
            && fight.encounter_id == 744
            && npc_id == Some(33067))
            .then(|| siege_turret_parent(fight, &actor.guid))
            .flatten(),
        name: shown(fight, unit.actor, &unit.name),
        kind: match unit.kind {
            UnitKind::Player => UnitKindDto::Player,
            UnitKind::Pet => UnitKindDto::Pet,
            UnitKind::Boss => UnitKindDto::Boss,
            UnitKind::Add => UnitKindDto::Add,
        },
        spec_id: unit.spec_id,
        spec_icon: unit.spec_icon.clone(),
        class_id: unit.class_id,
        owner: unit.owner,
        add_number: unit.add_number,
    }
}

fn siege_turret_parent(fight: &Fight, guid: &str) -> Option<ActorId> {
    if !guid.starts_with("Vehicle-") {
        return None;
    }
    let (chassis, spawn) = guid.rsplit_once('-')?;
    let (instance, _) = chassis.rsplit_once('-')?;
    // Ulduar logs a siege chassis and its attached turret under separate
    // templates with the same instance and spawn suffix.
    fight.actors.id(&format!("{instance}-33060-{spawn}"))
}

fn track_dto(track: &Track) -> TrackDto {
    TrackDto {
        actor: track.actor,
        t: track.t.clone(),
        x: track.x.iter().copied().map(centi).collect(),
        y: track.y.iter().copied().map(centi).collect(),
        facing: track.facing.iter().copied().map(centi).collect(),
        map: track.map.clone(),
    }
}

fn map_bounds_dto(bounds: &MapBounds) -> MapBoundsDto {
    MapBoundsDto {
        ui_map_id: bounds.ui_map_id,
        min_x: centi(bounds.min_x),
        max_x: centi(bounds.max_x),
        min_y: centi(bounds.min_y),
        max_y: centi(bounds.max_y),
    }
}

fn arena_frame_dto(frame: &ArenaFrame) -> ArenaFrameDto {
    ArenaFrameDto {
        ui_map_id: frame.ui_map_id,
        x: centi(frame.x),
        y: centi(frame.y),
        size_yd: frame.size_yd,
    }
}

fn health_dto(track: &HealthTrack) -> HealthTrackDto {
    HealthTrackDto {
        actor: track.actor,
        t: track.t.clone(),
        current: track.current.clone(),
        max: track.max.clone(),
    }
}

fn cast_dto(fight: &Fight, refs: &mut Refs, cast: &ReplayCast) -> ReplayCastDto {
    ReplayCastDto {
        caster: cast.caster,
        spell_id: refs.spell(fight, cast.spell),
        target: cast.target,
        start_ms: cast.start_ms,
        end_ms: cast.end_ms,
        launch_ms: cast.launch_ms,
        school: fight
            .spells
            .get(&cast.spell)
            .map_or(0, |spell| spell.school),
        outcome: match cast.outcome {
            ReplayCastOutcome::Completed => ReplayCastOutcomeDto::Completed,
            ReplayCastOutcome::Interrupted => ReplayCastOutcomeDto::Interrupted,
            ReplayCastOutcome::Failed => ReplayCastOutcomeDto::Failed,
        },
    }
}

fn aura_dto(fight: &Fight, refs: &mut Refs, aura: &ReplayAura) -> ReplayAuraDto {
    ReplayAuraDto {
        target: aura.target,
        source: aura.source,
        spell_id: refs.spell(fight, aura.spell),
        buff: aura.buff,
        start_ms: aura.start_ms,
        end_ms: aura.end_ms,
        stacks: aura
            .stacks
            .iter()
            .map(|StackChange { t, stacks }| StackChangeDto {
                t: *t,
                stacks: *stacks,
            })
            .collect(),
        raid_frame: aura.raid_frame,
        category: match aura.category {
            AuraCategory::Encounter => AuraCategoryDto::Encounter,
            AuraCategory::CrowdControl => AuraCategoryDto::CrowdControl,
            AuraCategory::Amp => AuraCategoryDto::Amp,
            AuraCategory::Cooldown => AuraCategoryDto::Cooldown,
            AuraCategory::Other => AuraCategoryDto::Other,
        },
        source_player: aura.source_player,
    }
}

fn effect_dto(fight: &Fight, refs: &mut Refs, effect: &EffectInstance) -> EffectDto {
    EffectDto {
        name: effect.name.clone(),
        spell_id: refs.spell(fight, effect.spell),
        caster: effect.caster,
        target: effect.target,
        anchor: effect.anchor.map(|anchor| match anchor {
            EffectAnchorAt::Ground { x, y, ui_map_id } => EffectAnchorDto::Ground {
                x: centi(x),
                y: centi(y),
                ui_map_id,
            },
            EffectAnchorAt::Unit { actor } => EffectAnchorDto::Unit { actor },
        }),
        radius_yd: effect.radius_yd,
        hit_spell_ids: effect.hit_spell_ids.clone(),
        shape: match effect.shape {
            EffectShape::Circle => EffectShapeDto::Circle,
            EffectShape::Cone { angle_deg, .. } => EffectShapeDto::Cone { angle_deg },
            EffectShape::Line { width_yd, .. } => EffectShapeDto::Line { width_yd },
            EffectShape::Annulus { inner_radius_yd } => EffectShapeDto::Annulus { inner_radius_yd },
        },
        facing: effect.facing,
        tracks_facing: effect.shape.direction() == Some(EffectDirection::CasterFacingDuringCast),
        ends_with_impact: effect.ends_with_impact,
        start_ms: effect.start_ms,
        end_ms: effect.end_ms,
        estimated: effect.estimated,
        kind: match effect.kind {
            EffectKind::Beneficial => EffectKindDto::Beneficial,
            EffectKind::Harmful => EffectKindDto::Harmful,
        },
        category: match effect.category {
            EffectCategory::RaidCd => EffectCategoryDto::RaidCd,
            EffectCategory::Heal => EffectCategoryDto::Heal,
            EffectCategory::BossMechanic => EffectCategoryDto::BossMechanic,
        },
        tick_window_ms: effect.tick_window_ms,
        affected: effect
            .affected
            .iter()
            .map(|span| AffectedSpanDto {
                actor: span.actor,
                start_ms: span.start_ms,
                end_ms: span.end_ms,
            })
            .collect(),
    }
}

fn death_dto(death: &ReplayDeath) -> ReplayDeathDto {
    ReplayDeathDto {
        actor: death.actor,
        t: death.t,
        until: death.until,
    }
}

#[cfg(test)]
mod tests {
    use openlogs_analysis::{
        Actors, AuraAction, AuraType, Event, EventKind, NO_SPELL, NOBODY, PositionSample,
        PowerSample, SpellInfo,
    };
    use openlogs_gamedata::{ArenaFrame, ChannelSpells, Curated, SpellClasses};
    use openlogs_index::MapBounds;
    use serde_json::json;

    use super::*;
    use crate::test_fight::{PLAYER_FLAGS, fight, unit};

    #[test]
    fn replay_keeps_pet_and_guardian_template_ids() {
        let mut actors = Actors::new();
        let owner = unit(&mut actors, "Player-1", "Owner", PLAYER_FLAGS);
        let pets = [
            ("Pet-0-6759-229-91019-165189-01003C0FEF", Some(165189)),
            ("Pet-0-4246-0-846-17252-01044B0E32", Some(17252)),
            ("Creature-0-1-1-1-510-0000000001", Some(510)),
            ("Pet-0-1-1-1-17252", None),
        ];
        let pet_actors = pets.map(|(guid, expected)| {
            let actor = unit(&mut actors, guid, "Companion", 0x1114);
            actors.set_owner(actor, owner);
            (actor, expected)
        });
        let fight = fight(actors, Vec::new());

        for (actor, expected) in pet_actors {
            let dto = unit_dto(
                &fight,
                &ReplayUnit {
                    actor,
                    name: "Companion".into(),
                    kind: UnitKind::Pet,
                    spec_id: None,
                    spec_icon: None,
                    class_id: None,
                    owner: Some(owner),
                    add_number: None,
                },
            );
            assert_eq!(dto.npc_id, expected);
            assert_eq!(dto.owner, Some(owner));
        }
        assert_eq!(fight.actors.get(pet_actors[0].0).npc_id(), None);
    }

    #[test]
    fn a_ground_anchor_without_floor_evidence_keeps_the_legacy_json() {
        let anchor = EffectAnchorDto::Ground {
            x: 1.0,
            y: 2.0,
            ui_map_id: None,
        };
        assert_eq!(
            serde_json::to_value(anchor).unwrap(),
            json!({ "type": "ground", "x": 1.0, "y": 2.0 })
        );
    }

    #[test]
    fn replay_dto_rounds_coordinates_and_names_spells() {
        let mut actors = Actors::new();
        let mage = unit(&mut actors, "Player-1", "Faelan-Emberfall-EU", PLAYER_FLAGS);
        let paladin = unit(
            &mut actors,
            "Player-2",
            "Brannoc-Emberfall-EU",
            PLAYER_FLAGS,
        );
        let event = |t, source, target, spell, kind| Event {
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
        let aura_mastery = EventKind::Aura {
            action: AuraAction::Applied,
            aura_type: AuraType::Buff,
            stacks: None,
            broken_by: NO_SPELL,
        };
        let mut fight = fight(
            actors,
            vec![
                event(1_000, mage, paladin, 44425, EventKind::CastSuccess),
                event(1_000, paladin, paladin, 31821, aura_mastery),
                event(1_500, mage, NOBODY, 97462, EventKind::CastSuccess),
            ],
        );
        fight.spells.insert(
            44425,
            SpellInfo {
                name: "Arcane Barrage".into(),
                school: 64,
            },
        );
        fight.positions.push(PositionSample {
            t: 500,
            actor: mage,
            x: 417.5549,
            y: -12.3449,
            facing: 1.5,
            ui_map_id: 2608,
        });
        fight.positions.push(PositionSample {
            t: 1_000,
            actor: paladin,
            x: 0.0,
            y: 0.0,
            facing: 0.0,
            ui_map_id: 2609,
        });
        fight.power.push(PowerSample {
            t: 1_000,
            actor: mage,
            power_type: 0,
            current: 120,
            max: 200,
            primary: true,
        });
        fight.map_bounds = vec![MapBounds {
            ui_map_id: 2608,
            min_x: 265.004,
            max_x: 885.0,
            min_y: -802.5,
            max_y: 127.5,
        }];
        let mut curated = Curated::bundled();
        curated.arena_frames = vec![ArenaFrame {
            encounter_id: fight.encounter_id,
            ui_map_id: 2608,
            x: 512.5,
            y: -340.25,
            size_yd: 110.0,
        }];

        let replay = openlogs_analysis::replay(
            &fight,
            &curated,
            &ChannelSpells::default(),
            &SpellClasses::default(),
        );
        let dto = replay_dto(&fight, &replay, true);
        let json = serde_json::to_value(&dto).unwrap();

        assert_eq!(json["advancedLogging"], true);
        assert_eq!(json["encounterId"], 3492);
        assert_eq!(json["roster"][0]["name"], "Faelan");
        let unit_name = |actor: ActorId| {
            dto.units
                .iter()
                .find(|u| u.actor == actor)
                .unwrap()
                .name
                .clone()
        };
        assert_eq!(unit_name(mage), "Faelan");
        assert_eq!(json["spells"]["44425"]["name"], "Arcane Barrage");
        assert_eq!(json["casts"][0]["spellId"], 44425);
        assert_eq!(
            json["power"],
            json!([{ "actor": mage, "powerType": 0, "t": [1000], "current": [120], "max": [200] }])
        );
        assert_eq!(
            json["targets"],
            json!([{ "actor": mage, "t": [1000], "target": [paladin] }])
        );
        let tracks = serde_json::to_string(&dto.tracks).unwrap();
        assert!(
            tracks.contains(r#""x":[417.55]"#) && tracks.contains(r#""y":[-12.34]"#),
            "{tracks}"
        );
        assert_eq!(json["tracks"][0]["map"], json!([2608]));
        assert_eq!(json["tracks"][1]["map"], json!([2609]));
        assert_eq!(
            json["maps"],
            json!([{ "uiMapId": 2608, "minX": 265.0, "maxX": 885.0, "minY": -802.5, "maxY": 127.5 }])
        );
        assert_eq!(
            json["arenaFrame"],
            json!({ "uiMapId": 2608, "x": 512.5, "y": -340.25, "sizeYd": 110.0 })
        );
        assert_eq!(
            json["effects"][0]["anchor"],
            json!({ "type": "unit", "actor": paladin })
        );
        let rallying = &json["effects"][1];
        let effects = serde_json::to_string(&dto.effects).unwrap();
        assert!(
            effects.contains(r#""anchor":{"type":"ground","x":417.55,"y":-12.34,"uiMapId":2608}"#),
            "{effects}"
        );
        assert_eq!(rallying["spellId"], 97462);
        assert_eq!(rallying["category"], "raid_cd");
        assert_eq!(rallying["radiusYd"], 40.0);
        assert_eq!(rallying["tickWindowMs"], 3000);
    }

    #[test]
    fn replay_auras_carry_their_category_and_crediting_player() {
        let mut actors = Actors::new();
        let rogue = unit(&mut actors, "Player-1", "Faelan-Emberfall-EU", PLAYER_FLAGS);
        let paladin = unit(
            &mut actors,
            "Player-2",
            "Brannoc-Emberfall-EU",
            PLAYER_FLAGS,
        );
        let stun = 900_042;
        let fight = fight(
            actors,
            vec![Event {
                t: 1_000,
                source: rogue,
                target: paladin,
                spell: stun,
                kind: EventKind::Aura {
                    action: AuraAction::Applied,
                    aura_type: AuraType::Debuff,
                    stacks: None,
                    broken_by: NO_SPELL,
                },
                source_logged_hostile: false,
                target_logged_hostile: false,
                source_logged_raid_vehicle: false,
                unit_hp: None,
            }],
        );
        let spell_classes =
            SpellClasses::from_json(r#"{ "classSpells": [900042], "crowdControl": [900042] }"#)
                .unwrap();

        let replay = openlogs_analysis::replay(
            &fight,
            &Curated::bundled(),
            &ChannelSpells::default(),
            &spell_classes,
        );
        let json = serde_json::to_value(replay_dto(&fight, &replay, false)).unwrap();

        assert_eq!(json["auras"][0]["category"], "crowdControl");
        assert_eq!(json["auras"][0]["sourcePlayer"], rogue);
    }
}

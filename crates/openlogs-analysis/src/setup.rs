use openlogs_parser::{CombatantInfo, CombatantStats, TalentPick, Timestamp, WeaponImbue};

/// A player's stats, gear and talents as one `COMBATANT_INFO` line logged them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Setup {
    /// When the line was logged, ms from the fight's start (negative: before it).
    pub logged_ms: i32,
    /// The log's wall-clock timestamp of the line.
    pub logged_at: Timestamp,
    pub stats: Option<CombatantStats>,
    pub gear: Vec<GearItem>,
    pub talents: Vec<TalentPick>,
    /// Points spent in each of the three Classic talent trees, in logged order.
    pub talent_points: Option<[u8; 3]>,
    /// Raw preparation evidence from an independently confirmed opening snapshot.
    pub preparation: Option<OpeningPreparation>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpeningPreparation {
    /// Forever natural flask observed before this pull and still within its lifetime.
    pub prior_flask: Option<u32>,
    pub prior_timed_buffs: Vec<u32>,
    pub at_ms: i32,
    pub aura_ids: Option<Vec<u32>>,
    pub auras: Option<Vec<OpeningAura>>,
    pub weapons: Option<Vec<WeaponImbue>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpeningAura {
    pub caster_guid: String,
    pub spell_id: u32,
    pub stacks: u32,
}

impl OpeningPreparation {
    pub(crate) fn of(info: &CombatantInfo<'_>, at_ms: i32) -> Self {
        let auras = info.initial_aura_entries().map(|entries| {
            entries
                .into_iter()
                .map(|entry| OpeningAura {
                    caster_guid: entry.caster_guid.to_string(),
                    spell_id: entry.spell_id,
                    stacks: entry.stacks,
                })
                .collect::<Vec<_>>()
        });
        Self {
            prior_flask: None,
            prior_timed_buffs: Vec::new(),
            at_ms,
            aura_ids: auras
                .as_ref()
                .map(|auras| auras.iter().map(|aura| aura.spell_id).collect()),
            auras,
            weapons: info.weapon_imbues(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GearItem {
    /// Position in the logged list, from 0.
    pub position: u8,
    pub item_id: u32,
    pub item_level: u32,
    /// The permanent, temporary and third enchant as logged; 0 for none.
    pub enchants: [u32; 3],
    /// Item bonus IDs in their logged order.
    pub bonus_ids: Vec<u32>,
    /// `(gem item, gem item level)` pairs.
    pub gems: Vec<(u32, u32)>,
}

impl Setup {
    pub(crate) fn of(info: &CombatantInfo<'_>, logged_ms: i32, logged_at: Timestamp) -> Self {
        Self {
            logged_ms,
            logged_at,
            stats: info.stats,
            gear: info
                .gear()
                .map(|slot| GearItem {
                    position: slot.position,
                    item_id: slot.item_id,
                    item_level: slot.item_level,
                    enchants: slot.enchants,
                    bonus_ids: slot.bonus_ids().collect(),
                    gems: slot.gems().collect(),
                })
                .collect(),
            talents: info.talent_picks().collect(),
            talent_points: info.talent_points,
            preparation: None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_keeps_classic_talent_tree_points() {
        let line = openlogs_parser::parse_line_with_version(
            "12/10/2026 18:49:10.1148  COMBATANT_INFO,Player-1-A,0,112,95,1242,1163,1189,0,0,0,28,28,28,949,949,949,0,0,0,0,0,0,8931,1603212609,(11,0,60),(),[]",
            &mut Vec::new(),
            Some(9),
        )
        .unwrap();
        let openlogs_parser::Event::CombatantInfo(info) = line.event else {
            panic!("expected a combatant snapshot");
        };
        let setup = Setup::of(&info, 0, line.timestamp);
        assert_eq!(setup.talent_points, Some([11, 0, 60]));
        assert!(setup.talents.is_empty());
    }
}

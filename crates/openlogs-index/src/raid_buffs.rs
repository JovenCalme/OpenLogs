use std::collections::{BTreeMap, HashMap};

use openlogs_parser::{AuraAction, AuraType, CombatEvent, CombatKind, Timestamp};

use crate::model::OpeningRaidBuff;

#[derive(Clone)]
struct AppliedBuff {
    source_guid: String,
    at: Timestamp,
    expires: Timestamp,
}

#[derive(Clone, Default)]
pub(crate) struct RaidBuffs(HashMap<String, BTreeMap<u32, AppliedBuff>>);

impl RaidBuffs {
    pub(crate) fn clear(&mut self) {
        self.0.clear();
    }

    pub(crate) fn note(&mut self, event: &CombatEvent<'_>, at: Timestamp) {
        let target = event.target.guid;
        if matches!(event.kind, CombatKind::UnitDied { unconscious: false }) {
            self.0.remove(target);
            return;
        }
        let CombatKind::Aura(change) = event.kind else {
            return;
        };
        if change.aura_type != AuraType::Buff {
            return;
        }
        let Some(spell) = event.spell else { return };
        let Some(duration) = duration_ms(spell.id) else {
            return;
        };
        if self
            .0
            .get(target)
            .and_then(|buffs| buffs.get(&spell.id))
            .is_some_and(|buff| at < buff.at)
        {
            return;
        }
        match change.action {
            AuraAction::Applied | AuraAction::Refresh => {
                self.0.entry(target.to_string()).or_default().insert(
                    spell.id,
                    AppliedBuff {
                        source_guid: event.source.guid.to_string(),
                        at,
                        expires: Timestamp(at.0 + i64::from(duration) * 1_000),
                    },
                );
            }
            AuraAction::Removed => {
                if let Some(active) = self.0.get_mut(target) {
                    active.remove(&spell.id);
                }
            }
            _ => {}
        }
    }

    pub(crate) fn opening(&mut self, at: Timestamp) -> HashMap<String, Vec<OpeningRaidBuff>> {
        self.0.retain(|_, buffs| {
            buffs.retain(|_, buff| buff.expires > at);
            !buffs.is_empty()
        });
        self.0
            .iter()
            .map(|(target, buffs)| {
                let buffs = buffs
                    .iter()
                    .filter_map(|(&spell_id, buff)| {
                        let remaining_ms = u32::try_from(buff.expires.millis_since(at)).ok()?;
                        (remaining_ms > 0 && buff.at <= at).then(|| OpeningRaidBuff {
                            spell_id,
                            source_guid: buff.source_guid.clone(),
                            remaining_ms,
                        })
                    })
                    .collect();
                (target.clone(), buffs)
            })
            .collect()
    }
}

/// Direct team buffs with finite duration, verified in Forever 1.60.1.71427
/// via SpellMisc.DurationIndex and effective SpellDuration. Excludes temporary
/// consumables, totems and range-based auras.
pub(crate) fn duration_ms(id: u32) -> Option<u32> {
    Some(match id {
        // Fortitude and Prayer of Fortitude.
        1243 | 1244 | 1245 | 2791 | 10937 | 10938 | 21562 | 21564
        // Divine Spirit and Prayer of Spirit.
        | 14752 | 14818 | 14819 | 27841 | 27681
        // Arcane Intellect and Arcane Brilliance.
        | 1459 | 1460 | 1461 | 10156 | 10157 | 23028
        // Mark and Gift of the Wild.
        | 1126 | 5232 | 5234 | 6756 | 8907 | 9884 | 9885 | 21849 | 21850
        // Blessing and Greater Blessing of Kings, Might and Wisdom.
        | 20217 | 25898
        | 19740 | 19834 | 19835 | 19836 | 19837 | 19838 | 25291 | 25782 | 25916
        | 19742 | 19850 | 19852 | 19853 | 19854 | 25290 | 25894 | 25918 => 3_600_000,
        1291335 | 1310503 => 1_800_000,
        // Shadow Protection, Prayer of Shadow Protection and Battle Shout.
        976 | 10957 | 10958 => 600_000,
        27683 => 1_200_000,
        5242 | 6192 | 6673 | 11549 | 11550 | 11551 | 25289 => 180_000,
        _ => return None,
    })
}

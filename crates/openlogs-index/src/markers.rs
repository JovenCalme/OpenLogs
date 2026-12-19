use std::collections::{BTreeMap, HashMap};

use openlogs_parser::Timestamp;

use crate::model::{MapBounds, WorldMarker};

/// The logging client writes the removals of a marker set up to this long before the
/// `ZONE_CHANGE` that leaves the instance.
const LEAVING_REMOVAL_MICROS: i64 = 10_000_000;

/// World markers the log shows as active, with those it hides while the player is away.
#[derive(Clone, Default)]
pub struct MarkerState {
    instance: Option<u32>,
    floor: Option<MapBounds>,
    active: BTreeMap<(u32, u8), WorldMarker>,
    /// Removals since the last placement, which may turn out to be the log hiding the
    /// markers because the player is leaving.
    removed: Vec<(Timestamp, WorldMarker)>,
    hidden: HashMap<u32, BTreeMap<u8, WorldMarker>>,
}

impl MarkerState {
    pub fn at_pull(instance: u32, floor: Option<MapBounds>, markers: &[WorldMarker]) -> Self {
        Self {
            instance: (instance != 0).then_some(instance),
            floor,
            active: markers.iter().map(|m| ((instance, m.marker), *m)).collect(),
            ..Self::default()
        }
    }

    pub fn set_floor(&mut self, floor: MapBounds) {
        self.floor = Some(floor);
    }

    pub fn floor(&self, instance: u32) -> Option<MapBounds> {
        self.floor.filter(|_| {
            self.instance
                .is_none_or(|id| instance == 0 || instance == id)
        })
    }

    pub fn place(&mut self, instance_id: u32, slot: u8, x: f32, y: f32) {
        let instance = if instance_id == 0 {
            self.instance.unwrap_or(0)
        } else {
            instance_id
        };
        if self.instance.is_none_or(|current| current == instance)
            && let Some(marker) = WorldMarker::from_placement(slot, x, y, self.floor(instance))
        {
            self.removed.clear();
            self.active.insert((instance, slot), marker);
        }
    }

    pub fn remove(&mut self, at: Timestamp, instance_id: Option<u32>, slot: u8) {
        let scope = instance_id.filter(|&id| id != 0);
        if let Some(instance) = scope.or(self.instance) {
            if let Some(marker) = self.active.remove(&(instance, slot))
                && self.instance == Some(instance)
            {
                self.removed.push((at, marker));
            }
        } else {
            // Removal lines carry no instance ID.
            self.active.retain(|(_, key), _| *key != slot);
        }
    }

    pub fn change_zone(&mut self, at: Timestamp, zone_id: u32) {
        if self.instance != Some(zone_id) {
            if let Some(left) = self.instance {
                let hidden = self
                    .removed
                    .iter()
                    .filter(|(removed_at, _)| {
                        (0..=LEAVING_REMOVAL_MICROS).contains(&(at.0 - removed_at.0))
                    })
                    .map(|(_, marker)| (marker.marker, *marker))
                    .collect();
                self.hidden.insert(left, hidden);
            }
            self.removed.clear();
            self.floor = None;
            self.active.retain(|(instance, _), _| *instance == zone_id);
            if let Some(hidden) = self.hidden.remove(&zone_id) {
                self.active.extend(
                    hidden
                        .into_iter()
                        .map(|(slot, marker)| ((zone_id, slot), marker)),
                );
            }
        }
        self.instance = Some(zone_id);
    }

    pub fn active(&self, instance: u32) -> Vec<WorldMarker> {
        let id = if instance != 0 {
            instance
        } else if let Some(id) = self.instance {
            id
        } else {
            let Some((&(id, _), _)) = self.active.first_key_value() else {
                return Vec::new();
            };
            if self.active.keys().any(|(other, _)| *other != id) {
                return Vec::new();
            }
            id
        };
        self.active
            .range((id, 0)..=(id, 7))
            .map(|(_, marker)| *marker)
            .collect()
    }
}

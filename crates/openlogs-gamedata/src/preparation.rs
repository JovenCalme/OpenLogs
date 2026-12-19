use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

use serde::{Deserialize, de::IgnoredAny};

#[derive(Deserialize)]
struct PreparationData {
    forever: PreparationGame,
    retail: PreparationGame,
    #[serde(default)]
    titan: PreparationGame,
    #[serde(default)]
    pandaria: PreparationGame,
}

#[derive(Default, Deserialize)]
struct PreparationGame {
    #[serde(default)]
    auras: BTreeMap<u32, IgnoredAny>,
}

struct AuraIds {
    forever: BTreeSet<u32>,
    retail: BTreeSet<u32>,
    titan: BTreeSet<u32>,
    pandaria: BTreeSet<u32>,
}

static AURA_IDS: OnceLock<AuraIds> = OnceLock::new();

pub fn preparation_aura_ids(game: &str) -> Option<&'static BTreeSet<u32>> {
    let data = AURA_IDS.get_or_init(|| {
        let parsed: PreparationData =
            serde_json::from_str(include_str!("../data/preparation.json"))
                .expect("bundled preparation aura keys");
        AuraIds {
            forever: parsed.forever.auras.into_keys().collect(),
            retail: parsed.retail.auras.into_keys().collect(),
            titan: parsed.titan.auras.into_keys().collect(),
            pandaria: parsed.pandaria.auras.into_keys().collect(),
        }
    });
    match game {
        "forever" => Some(&data.forever),
        "retail" => Some(&data.retail),
        "titan" => Some(&data.titan),
        "pandaria" => Some(&data.pandaria),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_preparation_ids_are_optional_and_separate() {
        let missing: PreparationData = serde_json::from_str(
            r#"{"forever":{"auras":{"1126":{}}},"retail":{"auras":{"1459":{}}}}"#,
        )
        .unwrap();
        assert!(missing.titan.auras.is_empty());
        assert!(missing.pandaria.auras.is_empty());
        let supported: PreparationData = serde_json::from_str(
            r#"{"forever":{"auras":{"1126":{}}},"retail":{"auras":{"1459":{}}},"titan":{"auras":{"48934":{}}},"pandaria":{"auras":{"113742":{}}}}"#,
        ).unwrap();
        assert_eq!(
            supported.titan.auras.into_keys().collect::<Vec<_>>(),
            [48934]
        );
        assert_eq!(
            supported.pandaria.auras.into_keys().collect::<Vec<_>>(),
            [113742]
        );
    }
}

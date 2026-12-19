use serde::{Deserialize, Serialize};

pub(crate) const BLACKROCK_SPIRE: u32 = 229;
pub(crate) const SCHOLOMANCE: u32 = 289;
pub(crate) const NORMAL_DUNGEON: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BlackrockSpireWing {
    Lower,
    Upper,
}

impl BlackrockSpireWing {
    pub(crate) fn from_encounter(id: u32) -> Option<Self> {
        // DungeonEncounter on Forever 1.60.1.71346; Mor Grayhoof is a lower-wing summon.
        match id {
            267..=275 | 3761 => Some(Self::Lower),
            3062 | 3063 | 3068..=3070 => Some(Self::Upper),
            _ => None,
        }
    }

    pub(crate) fn from_zone(name: &str) -> Option<Self> {
        let name = name.trim();
        match name {
            "黑石塔下层" | "黑石塔：下层" | "黑石塔下層" | "黑石塔：下層" => {
                Some(Self::Lower)
            }
            "黑石塔上层" | "黑石塔：上层" | "黑石塔上層" | "黑石塔：上層" => {
                Some(Self::Upper)
            }
            _ if name.eq_ignore_ascii_case(Self::Lower.name()) => Some(Self::Lower),
            _ if name.eq_ignore_ascii_case(Self::Upper.name()) => Some(Self::Upper),
            _ => None,
        }
    }

    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::Lower => "Lower Blackrock Spire",
            Self::Upper => "Upper Blackrock Spire",
        }
    }

    pub const fn group_size(self) -> u32 {
        match self {
            Self::Lower => 5,
            Self::Upper => 10,
        }
    }
}

// Maps with a normal five-player MapDifficulty in Forever 1.60.1.71346, plus
// Blackrock Spire, whose normal difficulty covers both wings. Names are CASC zhCN.
const MAPS: [(u32, &str); 30] = [
    (33, "影牙城堡"),
    (34, "暴风城监狱"),
    (36, "死亡矿井"),
    (43, "哀嚎洞穴"),
    (47, "剃刀沼泽"),
    (48, "黑暗深渊"),
    (70, "奥达曼"),
    (90, "诺莫瑞根"),
    (109, "沉没的神庙"),
    (129, "剃刀高地"),
    (189, "血色修道院"),
    (209, "祖尔法拉克"),
    (BLACKROCK_SPIRE, "黑石塔"),
    (230, "黑石深渊"),
    (SCHOLOMANCE, "通灵学院"),
    (329, "斯坦索姆"),
    (349, "玛拉顿"),
    (389, "怒焰裂谷"),
    (429, "厄运之槌"),
    (2784, "屠魔峡谷"),
    (2875, "卡拉赞墓穴"),
    (2959, "达拉然城"),
    (2970, "沉没之城"),
    (2974, "黑喉要塞"),
    (2994, "奥卡兹监狱"),
    (2998, "挖掘场：湿地"),
    (2999, "洛丹伦废墟"),
    (3001, "塑造者之台"),
    (3065, "领主大厅"),
    (3109, "密斯特曼托庄园"),
];

pub(crate) fn name_for_map(map: u32) -> Option<&'static str> {
    MAPS.iter()
        .find(|&&(id, _)| id == map)
        .map(|&(_, name)| name)
}

pub(crate) fn simultaneous_scholomance_bosses(first: u32, second: u32) -> bool {
    matches!((first, second), (2809, 2813) | (2813, 2809))
}

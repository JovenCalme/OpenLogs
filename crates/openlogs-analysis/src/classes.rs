use std::collections::HashMap;

use openlogs_gamedata::SpellClasses;
use openlogs_index::GameFlavor;

use crate::actors::ActorId;
use crate::fight::{EventKind, Fight};

/// Gives each player without a known spec the class most of their own casts belong to. A tie,
/// or no cast of a class spell, leaves the class unset; casts by their pets do not count.
pub fn infer_classes(fight: &mut Fight, spell_classes: &SpellClasses) {
    let mut casts: HashMap<ActorId, HashMap<u32, u32>> = fight
        .actors
        .players()
        .filter(|player| player.class().is_none())
        .map(|player| (player.id, HashMap::new()))
        .collect();
    let pandaria = fight.flavor == Some(GameFlavor::Pandaria);
    let mut specs = HashMap::new();
    for event in &fight.events {
        if event.kind != EventKind::CastSuccess {
            continue;
        }
        if pandaria && let Some(spec) = pandaria_cast_spec(event.spell) {
            // A conflicting cast invalidates the inference for the whole pull.
            let candidate = specs.entry(event.source).or_insert(Some(spec));
            if *candidate != Some(spec) {
                *candidate = None;
            }
        }
        if let (Some(per_class), Some(class)) = (
            casts.get_mut(&event.source),
            spell_classes.class_of(event.spell),
        ) {
            *per_class.entry(class).or_default() += 1;
        }
    }
    for (player, per_class) in casts {
        let class = most_cast(&per_class);
        fight.actors.set_class(player, class);
        if let Some(&Some(spec)) = specs.get(&player)
            && fight.actors.get(player).spec_id.unwrap_or_default() == 0
            && class.is_some()
            && crate::actors::spec_class(Some(spec)) == class
        {
            fight.actors.set_inferred_spec(player, spec);
        }
    }
}

// Signature casts unique to one SpecializationSpells.SpecID in MoP Classic 5.5.4.71317.
// The v9 talent tuple can omit the specialization even with advanced logging enabled.
fn pandaria_cast_spec(spell: u32) -> Option<u32> {
    Some(match spell {
        44425 | 5143 | 30451 => 62,
        11366 | 108853 | 11129 => 63,
        116 | 12472 | 84714 => 64,
        20473 | 85222 | 82327 | 53563 => 65,
        31935 | 53600 | 31850 => 66,
        85256 | 53385 | 84963 => 70,
        12294 | 7384 => 71,
        23881 | 85288 | 100130 => 72,
        23922 | 2565 | 20243 => 73,
        78674 | 48505 | 24858 => 102,
        5221 | 5217 | 52610 => 103,
        62606 | 5229 => 104,
        48438 | 18562 | 33763 => 105,
        55050 | 56815 | 55233 => 250,
        49143 | 49184 | 49020 => 251,
        55090 | 63560 | 85948 => 252,
        34026 | 19574 | 82692 => 253,
        53209 | 19434 => 254,
        3674 | 53301 => 255,
        47540 | 33206 | 62618 => 256,
        34861 | 47788 | 88625 => 257,
        15407 | 34914 | 2944 => 258,
        1329 | 32645 => 259,
        84617 | 13877 | 51690 => 260,
        16511 | 51713 | 53 => 261,
        61882 | 51490 => 262,
        60103 | 17364 | 51533 => 263,
        61295 | 98008 | 77472 => 264,
        30108 | 48181 | 103103 => 265,
        103958 | 105174 | 6353 => 266,
        116858 | 17962 | 29722 => 267,
        121253 | 115308 | 119582 => 268,
        113656 | 107428 | 116740 => 269,
        115151 | 116670 | 115175 => 270,
        _ => return None,
    })
}

fn most_cast(casts_per_class: &HashMap<u32, u32>) -> Option<u32> {
    let mut ranked: Vec<(u32, u32)> = casts_per_class
        .iter()
        .map(|(&class, &casts)| (casts, class))
        .collect();
    ranked.sort_unstable_by(|a, b| b.cmp(a));
    match ranked.as_slice() {
        [(first, _), (second, _), ..] if first == second => None,
        [(_, class), ..] => Some(*class),
        [] => None,
    }
}

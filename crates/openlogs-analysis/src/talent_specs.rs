use openlogs_gamedata::{Role, TalentTrees, TreeRole, tree_role};
use openlogs_index::{BEAR_FORMS, GameFlavor};

use crate::actors::{ActorId, TalentSpec};
use crate::auras::{AuraInterval, aura_intervals, union_ms};
use crate::fight::Fight;

/// A Feral Combat druid tanks a pull they spent at least this share of in Bear Form.
const BEAR_FORM_TANK_SHARE: f64 = 0.2;

/// Gives each player with talents the tree they put most points into, with their role in this
/// pull, and each player whose spec ID is one of the game's class specs that class.
pub fn assign_talent_specs(fight: &mut Fight, trees: &TalentTrees) {
    let players: Vec<(ActorId, Option<u32>)> = fight
        .actors
        .players()
        .map(|player| (player.id, player.spec_id))
        .collect();
    let mut bear_forms: Option<Vec<AuraInterval>> = None;
    for (player, spec_id) in players {
        let tree = fight
            .talents
            .get(&player)
            .and_then(|talents| trees.spec_of(talents.iter().copied()));
        let class = spec_id
            .and_then(|spec_id| trees.class_of_spec(spec_id))
            .or(tree.map(|tree| tree.class_id));
        if class.is_some() {
            fight.actors.set_class(player, class);
        }
        let spec = tree.map(|tree| TalentSpec {
            tree_id: tree.id,
            name: tree.name.clone(),
            icon: tree.icon.clone(),
            role: match tree_role(tree.id) {
                TreeRole::Fixed(role) => role,
                TreeRole::BearForm => {
                    let intervals = bear_forms.get_or_insert_with(|| bear_form_intervals(fight));
                    if bear_form_share(fight, intervals, player) >= BEAR_FORM_TANK_SHARE {
                        Role::Tank
                    } else {
                        Role::Damage
                    }
                }
            },
        });
        fight.actors.set_talent_spec(player, spec);
    }
}

fn bear_form_intervals(fight: &Fight) -> Vec<AuraInterval> {
    aura_intervals(fight)
        .into_iter()
        .filter(|interval| BEAR_FORMS.contains(&interval.spell))
        .collect()
}

fn bear_form_share(fight: &Fight, bear_forms: &[AuraInterval], player: ActorId) -> f64 {
    let duration = i32::try_from(fight.duration_ms).unwrap_or(i32::MAX);
    if duration <= 0 {
        return 0.0;
    }
    let spans: Vec<(i32, i32)> = bear_forms
        .iter()
        .filter(|interval| interval.target == player)
        .map(|interval| (interval.start_ms, interval.end_ms))
        .collect();
    if spans.is_empty() && fight.in_bear_form_at_start.contains(&player) {
        return 1.0;
    }
    union_ms(&spans, 0, duration) as f64 / f64::from(duration)
}

/// Older Classic snapshots log points in three trees in place of a specialization ID.
/// Keep that ID unknown. The role alone can still be supported by the opening snapshot.
pub fn classic_talent_role(fight: &Fight, player: ActorId) -> Option<Role> {
    if !matches!(
        fight.flavor,
        Some(GameFlavor::Titan | GameFlavor::ClassicEra)
    ) {
        return None;
    }
    let class = fight.actors.get(player).class()?;
    let setup = fight.setups.get(&player)?;
    let points = setup.talent_points?;
    let auras = setup
        .preparation
        .as_ref()
        .and_then(|prep| prep.aura_ids.as_deref())
        .unwrap_or_default();
    if class == 6 && fight.flavor == Some(GameFlavor::Titan) {
        // Any of the three death knight trees can tank. Check Frost vs. Blood/Unholy Presence.
        return match (
            auras.contains(&48263),
            auras.contains(&48265) || auras.contains(&48266),
        ) {
            (true, false) => Some(Role::Tank),
            (false, true) => Some(Role::Damage),
            _ => None,
        };
    }
    match point_tree(class, points)? {
        TreeRole::Fixed(role) => Some(role),
        TreeRole::BearForm => {
            let bear = fight.in_bear_form_at_start.contains(&player)
                || auras.iter().any(|id| BEAR_FORMS.contains(id));
            match (bear, auras.contains(&768)) {
                (true, false) => Some(Role::Tank),
                (false, true) => Some(Role::Damage),
                _ => None,
            }
        }
    }
}

fn point_tree(class: u32, points: [u8; 3]) -> Option<TreeRole> {
    // TalentTab IDs by ClassMask and OrderIndex, Titan 3.80.2.71312 and Era 1.15.9.71313.
    let trees = match class {
        1 => [161, 164, 163],
        2 => [382, 383, 381],
        3 => [361, 363, 362],
        4 => [182, 181, 183],
        5 => [201, 202, 203],
        7 => [261, 263, 262],
        8 => [81, 41, 61],
        9 => [302, 303, 301],
        11 => [283, 281, 282],
        _ => return None,
    };
    let max = points.iter().max()?;
    let mut best = (0..3).filter(|&i| &points[i] == max);
    let first = best.next()?;
    best.next().is_none().then(|| tree_role(trees[first]))
}

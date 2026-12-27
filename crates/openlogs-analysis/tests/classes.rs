mod support;

use openlogs_analysis::{ActorId, EventKind, NOBODY, infer_classes};
use openlogs_gamedata::SpellClasses;
use support::{FightBuilder, PET_FLAGS, PLAYER_FLAGS};

const ROGUE: u32 = 4;

const SINISTER_STRIKE: u32 = 1752;
const EVISCERATE: u32 = 196819;
const FIREBALL: u32 = 133;
const ARCANE_SHOT: u32 = 185358;

fn spell_classes() -> SpellClasses {
    let options = format!(
        "ID,SpellID,SpellClassSet\n1,{SINISTER_STRIKE},8\n2,{EVISCERATE},8\n3,{FIREBALL},3\n4,{ARCANE_SHOT},9\n"
    );
    SpellClasses::from_csv(options.as_bytes(), b"ID,EffectAura,SpellID\n").unwrap()
}

fn cast(b: &mut FightBuilder, t: i32, source: ActorId, spell: u32) {
    b.push(t, source, NOBODY, spell, EventKind::CastSuccess);
}

#[test]
fn class_follows_most_casts() {
    let mut b = FightBuilder::new(30_000);
    let player = b.unit("Player-1", "Ravel-Ashwood-EU", PLAYER_FLAGS);
    cast(&mut b, 1_000, player, SINISTER_STRIKE);
    cast(&mut b, 2_000, player, FIREBALL);
    cast(&mut b, 3_000, player, EVISCERATE);
    cast(&mut b, 4_000, player, SINISTER_STRIKE);
    let mut fight = b.build();

    infer_classes(&mut fight, &spell_classes());

    assert_eq!(fight.actors.get(player).class_id, Some(ROGUE));
}

#[test]
fn class_tie_or_pet_casts_leave_it_unset() {
    let mut b = FightBuilder::new(30_000);
    let undecided = b.unit("Player-1", "Ravel-Ashwood-EU", PLAYER_FLAGS);
    cast(&mut b, 1_000, undecided, SINISTER_STRIKE);
    cast(&mut b, 2_000, undecided, FIREBALL);
    let owner = b.unit("Player-2", "Tamsin-Ashwood-EU", PLAYER_FLAGS);
    let pet = b.unit("Pet-0-1-1-1-1-0001", "Wolf", PET_FLAGS);
    b.fight.actors.set_owner(pet, owner);
    cast(&mut b, 1_000, pet, ARCANE_SHOT);
    let mut fight = b.build();

    infer_classes(&mut fight, &spell_classes());

    assert_eq!(fight.actors.get(undecided).class_id, None);
    assert_eq!(fight.actors.get(owner).class_id, None);
}

#[test]
fn a_spec_of_zero_still_takes_the_class_from_casts() {
    let mut b = FightBuilder::new(30_000);
    let player = b.unit("Player-1", "Ravel-Ashwood-EU", PLAYER_FLAGS);
    b.fight.actors.set_spec(player, 0);
    cast(&mut b, 1_000, player, SINISTER_STRIKE);
    let mut fight = b.build();

    infer_classes(&mut fight, &spell_classes());

    assert_eq!(fight.actors.get(player).class(), Some(ROGUE));
}

#[test]
fn pandaria_missing_spec_uses_unambiguous_own_casts_only() {
    use openlogs_gamedata::Role;
    use openlogs_index::GameFlavor;

    let identify = |flavor, recorded, spells: &[u32]| {
        let mut b = FightBuilder::new(30_000);
        let player = b.unit("Player-1", "Sun", PLAYER_FLAGS);
        b.fight.actors.set_spec(player, recorded);
        for &spell in spells {
            cast(&mut b, 1_000, player, spell);
        }
        let mut fight = b.build();
        fight.flavor = Some(flavor);
        let classes = SpellClasses::from_csv(
            b"ID,SpellID,SpellClassSet\n1,20473,10\n2,31935,10\n3,85256,10\n4,20271,10\n",
            b"ID,EffectAura,SpellID\n",
        )
        .unwrap();
        infer_classes(&mut fight, &classes);
        let actor = fight.actors.get(player);
        assert_eq!(actor.spec_id, Some(recorded));
        actor.shown_spec().map(|s| s.role)
    };
    use GameFlavor::Pandaria;
    assert_eq!(identify(Pandaria, 0, &[20473, 20271]), Some(Role::Healer));
    assert_eq!(identify(Pandaria, 0, &[31935]), Some(Role::Tank));
    assert_eq!(identify(Pandaria, 0, &[85256]), Some(Role::Damage));
    assert_eq!(identify(Pandaria, 0, &[31935, 20473]), None);
    assert_eq!(identify(Pandaria, 0, &[20271]), None);
    assert_eq!(identify(Pandaria, 65, &[31935]), Some(Role::Healer));
    assert_eq!(identify(GameFlavor::Titan, 0, &[20473]), None);
}

#[test]
fn classic_roles_use_tree_points_and_opening_forms_only_in_matching_clients() {
    use openlogs_analysis::{OpeningPreparation, Setup, classic_talent_role};
    use openlogs_gamedata::Role::{Damage, Healer, Tank};
    use openlogs_index::GameFlavor::{ClassicEra, Retail, Titan};
    use openlogs_parser::Timestamp;

    let role = |game, family: u32, points, auras| {
        let mut b = FightBuilder::new(60_000);
        let player = b.unit("Player-1", "Aster", PLAYER_FLAGS);
        b.fight.actors.set_spec(player, 0);
        cast(&mut b, 1_000, player, 12345);
        let mut fight = b.build();
        fight.flavor = Some(game);
        fight.setups.insert(
            player,
            Setup {
                logged_ms: 0,
                logged_at: Timestamp(0),
                stats: None,
                gear: vec![],
                talents: vec![],
                talent_points: Some(points),
                preparation: Some(OpeningPreparation {
                    prior_flask: None,
                    prior_timed_buffs: vec![],
                    at_ms: 0,
                    aura_ids: Some(auras),
                    auras: None,
                    weapons: None,
                }),
            },
        );
        let csv = format!("ID,SpellID,SpellClassSet\n1,12345,{family}\n");
        let classes = SpellClasses::from_csv(csv.as_bytes(), b"ID,EffectAura,SpellID\n").unwrap();
        infer_classes(&mut fight, &classes);
        assert_eq!(fight.actors.get(player).spec_id, Some(0));
        classic_talent_role(&fight, player)
    };

    assert_eq!(role(Titan, 10, [0, 52, 18], vec![]), Some(Tank));
    assert_eq!(role(Titan, 10, [53, 10, 8], vec![]), Some(Healer));
    assert_eq!(role(Titan, 6, [11, 0, 60], vec![]), Some(Damage));
    assert_eq!(role(ClassicEra, 6, [20, 31, 0], vec![]), Some(Healer));
    assert_eq!(role(Titan, 6, [0, 35, 35], vec![]), None);
    assert_eq!(role(Titan, 6, [0, 0, 0], vec![]), None);
    assert_eq!(role(Retail, 10, [0, 52, 18], vec![]), None);
    assert_eq!(role(Titan, 15, [51, 13, 7], vec![48263]), Some(Tank));
    assert_eq!(role(Titan, 15, [51, 13, 7], vec![48266]), Some(Damage));
    assert_eq!(role(Titan, 15, [51, 13, 7], vec![]), None);
    assert_eq!(role(Titan, 7, [0, 52, 18], vec![9634]), Some(Tank));
    assert_eq!(role(Titan, 7, [0, 52, 18], vec![768]), Some(Damage));
    assert_eq!(role(Titan, 7, [0, 52, 18], vec![]), None);
}

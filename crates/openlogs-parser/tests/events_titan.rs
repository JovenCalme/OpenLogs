use openlogs_parser::{CombatEvent, CombatKind, Event, Power, parse_line_with_version};

fn event(line: &str) -> Event<'_> {
    parse_line_with_version(line, &mut Vec::new(), Some(9))
        .unwrap()
        .event
}

fn combat(line: &str) -> CombatEvent<'_> {
    let Event::Combat(event) = event(line) else {
        panic!("expected a combat event");
    };
    event
}

#[test]
fn reads_titan_damage_amounts_and_advanced_position() {
    let hit = combat(
        r#"12/10/2026 18:49:10.1148  SPELL_DAMAGE,Player-1-A,"Mage",0x512,0x0,Creature-0-1-603-1-33113-A,"Flame Leviathan",0xa48,0x0,62363,"Anti-Air Rocket",0x5,Creature-0-1-603-1-33113-A,0000000000000000,11497,31500,0,0,0,0,0,-1,0,0,0,-487.15,-29.46,147,3.1416,80,20003,21000,-1,5,7,12,31,1,nil,nil,ST"#,
    );
    let CombatKind::Damage(damage) = hit.kind else {
        panic!("expected a damage event");
    };
    assert_eq!(
        (damage.amount, damage.base_amount, damage.school),
        (20003, 21000, 5)
    );
    assert_eq!(
        (damage.resisted, damage.blocked, damage.absorbed),
        (7, 12, 31)
    );
    assert!(damage.single_target && damage.critical);
    let snapshot = hit.advanced.unwrap();
    assert_eq!((snapshot.current_hp, snapshot.max_hp), (11497, 31500));
    assert_eq!(
        (snapshot.x, snapshot.y, snapshot.ui_map_id),
        (-487.15, -29.46, 147)
    );
    assert_eq!(snapshot.level, 80);
}

#[test]
fn reads_titan_vehicle_damage_to_a_building_without_a_unit_snapshot() {
    let event = combat(
        r#"12/10/2026 18:43:25.5968  SPELL_BUILDING_DAMAGE,Vehicle-0-1-603-1-33109-A,"Siege Engine",0x1114,0x0,GameObject-0-1-603-1-194415-A,"Storm Beacon",0x4228,0x0,62489,"Pyrite",0x44,6027,6027,0,68,0,0,0,nil,nil,nil"#,
    );
    let CombatKind::Damage(damage) = event.kind else {
        panic!("expected a damage event");
    };
    assert_eq!(
        (damage.via, damage.amount),
        (openlogs_parser::DamageVia::Building, 6027)
    );
    assert!(event.advanced.is_none());
}

#[test]
fn reads_titan_heal_and_resource_fields() {
    let heal = combat(
        r#"12/10/2026 18:49:10.1148  SPELL_HEAL,Player-1-A,"Paladin",0x512,0x0,Player-1-B,"Tank",0x514,0x0,48821,"Holy Shock",0x2,Player-1-B,0000000000000000,100,100,618,2201,21848,0,0,0,31490,32239,270,318.43,-83.12,147,0.3688,240,6641,6641,1990,0,nil"#,
    );
    let CombatKind::Heal(event) = heal.kind else {
        panic!("expected a heal event");
    };
    assert_eq!((event.amount, event.overheal), (6641, 1990));
    assert_eq!(
        heal.advanced.unwrap().powers().next(),
        Some(Power {
            power_type: 0,
            current: 31490,
            max: 32239
        })
    );

    let event = combat(
        r#"12/10/2026 18:49:10.1148  SPELL_PERIODIC_ENERGIZE,Player-1-A,"Paladin",0x512,0x0,Player-1-B,"Tank",0x514,0x0,20168,"Seal of Wisdom",0x2,Player-1-B,0000000000000000,100,100,618,2201,21848,0,0,0,32239,32239,0,322.94,-84.24,147,1.2808,240,786.5000,504.0000,0,32239"#,
    );
    let CombatKind::Energize(resource) = event.kind else {
        panic!("expected a resource event");
    };
    assert_eq!((resource.amount, resource.over_energize), (786.5, 504.0));
    assert_eq!((resource.power_type, resource.max_power), (0, 32239));
}

#[test]
fn reads_titan_absorbs_without_a_critical_field() {
    for (line, attack_id, shield, amount) in [
        (
            r#"12/10/2026 18:49:10.1148  SPELL_ABSORBED,Creature-0-1-603-1-33113-A,"Boss",0xa48,0x0,Player-1-B,"Tank",0x514,0x0,64721,"Flame Vents",0x4,Player-1-B,"Tank",0x514,0x0,52286,"Will of the Necropolis",0x1,546,4084"#,
            Some(64721),
            52286,
            546,
        ),
        (
            r#"12/10/2026 18:49:10.1148  SPELL_ABSORBED,Creature-0-1-603-1-33113-A,"Boss",0xa48,0x0,Player-1-B,"Tank",0x514,0x0,Player-1-A,"Priest",0x512,0x0,48066,"Power Word: Shield",0x2,4739,5506"#,
            None,
            48066,
            4739,
        ),
    ] {
        let event = combat(line);
        let CombatKind::Absorbed(absorb) = event.kind else {
            panic!("expected an absorb event");
        };
        assert_eq!(event.spell.map(|spell| spell.id), attack_id);
        assert_eq!((absorb.absorb_spell.id, absorb.amount), (shield, amount));
    }
}

#[test]
fn preserves_titan_encounter_result_and_combatant_without_inventing_a_specialization() {
    let Event::EncounterEnd(end) =
        event(r#"12/10/2026 18:54:13.2098  ENCOUNTER_END,744,"Flame Leviathan",244,25,1"#)
    else {
        panic!("expected an encounter end");
    };
    assert_eq!(
        (end.encounter_id, end.success, end.duration_ms),
        (744, true, 0)
    );

    let Event::CombatantInfo(info) = event(
        "12/10/2026 18:49:10.1148  COMBATANT_INFO,Player-1-A,0,112,95,1242,1163,1189,0,0,0,28,28,28,949,949,949,0,0,0,0,0,0,8931,1603212609,(11,0,60),(),[],[],0,0,(891,434,433,168,551,672,0,0,0)",
    ) else {
        panic!("expected a combatant snapshot");
    };
    assert_eq!(
        (info.guid, info.faction, info.spec_id),
        ("Player-1-A", 0, 0)
    );
    assert_eq!(info.talent_points, Some([11, 0, 60]));
}

#[test]
fn only_reads_exactly_three_nonnegative_talent_point_totals() {
    for specialization in [
        "()",
        "(1,2)",
        "(1,2,3,4)",
        "(,2,3)",
        "(1,-2,3)",
        "(1,256,3)",
        "577",
    ] {
        let line = format!(
            "12/10/2026 18:49:10.1148  COMBATANT_INFO,Player-1-A,0,112,95,1242,1163,1189,0,0,0,28,28,28,949,949,949,0,0,0,0,0,0,8931,1603212609,{specialization},(),[]"
        );
        let Event::CombatantInfo(info) = event(&line) else {
            panic!("expected a combatant snapshot");
        };
        assert_eq!(info.talent_points, None, "{specialization}");
        assert_eq!(info.spec_id, specialization.parse().unwrap_or(0));
    }
}

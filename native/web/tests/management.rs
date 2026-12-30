//! The budget, the statistics, the data maps, the disasters and the units: what
//! stage 4b of `docs/web-port` adds.

use sc2k_render::minimap::{MinimapCity, Mode};
use sc2k_sim::sim::disasters::focus;
use sc2k_sim::sim::economy::budget;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::{sc2budget_layout, sc2microsim_layout, sc2misc_layout as misc};
use sc2k_sim::sim::overlay;
use sc2k_view::snapshot::painter_city;
use sc2k_web::events::Kind;
use sc2k_web::finance::{self, ITEMS, Rates};
use sc2k_web::game::Game;
use sc2k_web::painter::ALL_ALTITUDES;
use sc2k_web::{data_map, files, statistics, tools};
use std::path::Path;

const TICK: f64 = 200.0;
const CHEETAH: i64 = 4;
const AGE: usize = 3;
const QUESTION: usize = 9;
const DISASTER: usize = 10;
const DAYS_PER_YEAR: i64 = 300;
const MIDDLE: Vec2i = Vec2i::new(64, 64);
const WANTED: Rates = [3, 4, 5, 0, 0, 60, 70, 80, 90, 100, 50, 40, 30, 20, 10, 0];

// the places in finance::report
const HEADER: usize = 7;
const YEAR_TO_DATE: usize = 4;
const RATE: usize = 1;

fn city() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(CHEETAH).unwrap();
    game.session.city.set_misc_u32(misc::NO_DISASTERS, 1);

    game
}

fn number(game: &Game, at: usize) -> i64 {
    game.status()[at] as i64
}

fn rates(game: &Game) -> Rates {
    finance::rates(&game.session.city, None)
}

/// Copy the city through its saved bytes.
fn reopened(game: &mut Game) -> Game {
    let bytes = game.save().unwrap();
    let state = game.save_state(&bytes);
    let (game, restored) = Game::resume(&bytes, &state, 1).unwrap();
    assert!(restored);

    game
}

/// Run until `done`, and answer all but the annual budget.
fn run(game: &mut Game, now: &mut f64, calls: usize, done: impl Fn(&Game) -> bool) {
    for _ in 0..calls {
        if done(game) {
            return;
        }

        if number(game, QUESTION) > 0 {
            game.answer(false).unwrap();
        } else {
            *now += TICK;
            game.advance(TICK, *now).unwrap();
        }
    }

    assert!(done(game), "{calls} calls are not enough");
}

fn wanted(game: &Game) -> Rates {
    let mut rates = WANTED;
    let own = finance::rates(&game.session.city, None);
    rates[3..5].copy_from_slice(&own[3..5]);

    rates
}

#[test]
fn rates_stay_in_range_and_in_the_saved_city() {
    let mut game = city();
    let before = rates(&game);
    let mut wild = [1000; ITEMS];
    wild[1] = -5;
    let tamed = finance::rates(&game.session.city, Some(wild));
    assert_eq!(tamed[..6], [22, 0, 22, before[3], before[4], 100]);

    // a look at other rates changes nothing
    finance::report(&game.session.city, &tamed);
    finance::months(&game.session.city, &tamed);
    assert_eq!(rates(&game), before);

    game.set_budget(Some(WANTED), false).unwrap();
    let mut game = reopened(&mut game);
    assert_eq!(rates(&game), wanted(&game));
    assert!(!game.session.city.auto_budget_enabled());
    game.set_budget(None, true).unwrap();
    assert_eq!(rates(&game), wanted(&game));
    assert!(game.session.city.auto_budget_enabled());
}

/// The report has a copy of the private divisors of the budget phase.
#[test]
fn each_item_divides_as_the_settlement_does() {
    for item in 0..ITEMS {
        let mut game = city();
        let city = &mut game.session.city;

        for other in 0..ITEMS as i64 {
            let offset = misc::BUDGETS + other * sc2budget_layout::RECORD_SIZE + sc2budget_layout::YEAR_TO_DATE;
            city.set_misc_i32(offset, if other == item as i64 { 12_000_000 } else { 0 });
        }

        city.set_misc_u32(misc::YEAR_END, 1);
        let report = finance::report(city, &finance::rates(city, None));
        let settled = budget::settle_year(city, true);
        assert!(settled.settled_year);
        let change = settled.funds_after - settled.funds_before;
        assert_ne!(change, 0);
        assert_eq!(report[YEAR_TO_DATE] as i64, change, "{item}");
        assert_eq!(report[HEADER + item * 4 + 2] as i64, change, "{item}");
    }
}

#[test]
fn the_annual_answer_counts_in_the_new_year() {
    let mut game = city();
    game.set_budget(None, false).unwrap();
    let old = rates(&game);
    assert!(game.answer_budget(Some(WANTED), false).is_err());
    let mut now = 0.0;
    run(&mut game, &mut now, 10_000, |game| number(game, QUESTION) == 1);
    assert_eq!(game.question_facts()[..2], [1.0, 0.0]);

    // the old year keeps its rates; the settlement comes with the answer
    let due = finance::report(&game.session.city, &rates(&game));
    assert_eq!((due[1], due[2]), (1.0, 12.0));
    assert_eq!(rates(&game)[0], old[0]);
    let funds = game.session.city.funds();
    game.answer_budget(Some(WANTED), false).unwrap();
    assert_eq!(rates(&game), wanted(&game));
    let paid = game.session.city.funds() - funds;
    // the sum of the report rounds once, the settlement for each item
    assert!(
        (paid - due[YEAR_TO_DATE] as i64).abs() <= ITEMS as i64,
        "{paid} {}",
        due[YEAR_TO_DATE]
    );

    let last = number(&game, AGE) + 60;
    run(&mut game, &mut now, 2000, |game| number(game, AGE) >= last);
    let months = finance::months(&game.session.city, &rates(&game));
    assert_eq!(months[RATE], f64::from(WANTED[0]));
    assert_eq!(months[5 * 12 * 3 + RATE], f64::from(WANTED[5]));
}

#[test]
fn the_months_of_an_item_add_up_to_its_year() {
    let game = city();
    let city = &game.session.city;
    let report = finance::report(city, &rates(&game));
    let months = finance::months(city, &rates(&game));

    for item in 0..ITEMS {
        let sum: f64 = months[item * 36..][..36].chunks(3).map(|month| month[2]).sum();
        assert_eq!(sum, report[HEADER + item * 4 + 3], "{item}");
    }
}

#[test]
fn ordinances_and_bonds_change_the_city() {
    let mut game = city();

    for ordinance in 0..20 {
        for enabled in [true, false, true] {
            game.set_ordinance(ordinance, enabled).unwrap();
            let list = finance::ordinance_list(&game.session.city).unwrap();
            assert_eq!(list.len(), 43);
            assert_eq!(list[3 + ordinance as usize * 2], f64::from(u8::from(enabled)));
        }
    }

    let list = finance::ordinance_list(&game.session.city).unwrap();
    let sum: f64 = list[3..].chunks(2).map(|ordinance| ordinance[1]).sum();
    assert!((sum - list[0]).abs() <= 20.0, "{sum} {}", list[0]);
    assert!(game.set_ordinance(20, true).is_err());
    assert!(game.set_ordinance(-1, true).is_err());

    let funds = game.session.city.funds();
    let mut count = 0;

    while game.change_bonds(true).unwrap() == 0 {
        count += 1;
        assert!(count <= 50);
    }

    let bonds = finance::bond_list(&game.session.city).unwrap();
    assert_eq!((bonds[0], bonds.len()), (f64::from(count), 9 + count as usize));
    assert_eq!(game.session.city.funds() - funds, i64::from(count) * 10_000);
    assert_ne!(bonds[6], 0.0);

    while game.change_bonds(false).unwrap() == 0 {
        count -= 1;
    }

    assert_eq!((count, game.change_bonds(false).unwrap()), (0, 3));
    game.session.city.set_misc_i32(misc::FUNDS, 20_000);
    game.change_bonds(true).unwrap();
    game.session.city.set_misc_i32(misc::FUNDS, 9_999);
    assert_eq!(game.change_bonds(false).unwrap(), 4);
}

#[test]
fn an_industry_tax_changes_one_or_all() {
    let mut game = city();
    game.set_industry_tax(4, 13).unwrap();
    let taxes = |game: &Game| -> Vec<f64> {
        statistics::industries(&game.session.city)[1..]
            .chunks(3)
            .map(|item| item[1])
            .collect()
    };
    let one = taxes(&game);
    assert_eq!((one.len(), one[4]), (11, 13.0));
    assert_ne!(one[3], 13.0);
    game.set_industry_tax(-1, 99).unwrap();
    assert_eq!(taxes(&reopened(&mut game)), [20.0; 11]);
    assert!(game.set_industry_tax(11, 5).is_err());
}

/// The values of each map give back the colors of the map window.
#[test]
fn the_data_maps_agree_with_the_original_colors() {
    let mut game = city();
    let mut now = 0.0;
    let last = number(&game, AGE) + 50;
    run(&mut game, &mut now, 2000, |game| number(game, AGE) >= last);
    let city = &game.session.city;
    let maps = painter_city(city, ALL_ALTITUDES);
    let edge = city.map_size as usize;
    let mut most = 0;

    for (kind, mode) in data_map::MODES.into_iter().enumerate() {
        let data = mode.chunk().and_then(|id| city.chunk(id)).map_or(&[][..], |chunk| &chunk.data);
        let original = MinimapCity {
            edge,
            buildings: &maps.buildings,
            zones: &maps.zones,
            flags: &maps.flags,
            underground: &maps.underground,
            altitude: &maps.altitude,
            data,
        };
        let values = data_map::values(city, kind).unwrap();
        assert_eq!(values.len(), edge * edge);
        most = most.max(values.iter().collect::<std::collections::BTreeSet<_>>().len());
        // one value stands for one color, except the land, whose colors are for the ground
        let mut colors = std::collections::BTreeMap::new();

        for (tile, value) in values.iter().enumerate() {
            let color = original.color_index(tile / edge, tile % edge, mode);

            if matches!(mode, Mode::Growth) || (*value == 0 && !matches!(mode, Mode::Structures)) {
                continue;
            }

            let first = *colors.entry(*value).or_insert(color);
            assert_eq!(color, first, "map {kind}, value {value}");
        }
    }

    assert!(most > 10);
    assert!(data_map::values(city, 18).is_err());
}

#[test]
fn each_disaster_starts_and_runs() {
    let mut started = Vec::new();

    for disaster in 1..=18 {
        let mut game = city();

        if !game.start_disaster(disaster, MIDDLE).unwrap() {
            // no plant of the kind that these two need
            assert!([9, 10].contains(&disaster), "{disaster}");
            continue;
        }

        started.push(disaster);
        let first = game.events.iter().next().unwrap();
        assert_eq!((first.kind, first.values[0]), (Kind::DisasterStart, disaster));
        let mut now = 0.0;

        for call in 0..300 {
            now += TICK;
            game.advance(TICK, now).unwrap();

            if call == 100 {
                game = reopened(&mut game);
            }
        }

        assert!(game.emergency().unwrap().len() >= 12);
        assert!(game.save().is_ok());
    }

    assert!(started.len() >= 16, "{started:?}");
    let mut game = city();
    assert!(game.start_disaster(0, MIDDLE).is_err());
    assert!(game.start_disaster(19, MIDDLE).is_err());
    assert!(game.start_disaster(1, Vec2i::new(128, 0)).is_err());
}

/// The dry tiles without anything on them.
fn free_tiles(game: &Game) -> Vec<Vec2i> {
    let city = &game.session.city;

    (0..city.map_size * city.map_size)
        .filter(|tile| {
            let tile = *tile as usize;

            city.xtxt.data[tile] == 0 && city.xbit.data[tile] & 4 == 0
        })
        .map(|tile| Vec2i::new(tile / city.map_size, tile % city.map_size))
        .collect()
}

#[test]
fn units_go_in_turn_and_stay_in_the_saved_state() {
    let mut game = city();
    let tiles = free_tiles(&game);
    let mut free = tiles.into_iter().skip(5000);
    let mut next = || free.next().unwrap();
    assert_eq!(game.send_unit(0, next())[0], tools::Reason::Unavailable as i64 as f64);

    // the first disaster, with two more stations
    assert!(game.start_disaster(1, MIDDLE).unwrap());
    game.session.engine.dispatch_capacity = [2, 1, 3];
    let went: Vec<f64> = (0..3).map(|_| game.send_unit(0, next())[1]).collect();
    assert_eq!(went, [1.0, 2.0, 1.0]);

    // the turn and the places come back with the state
    let mut copy = reopened(&mut game);
    let (tile, military) = (next(), next());

    for game in [&mut game, &mut copy] {
        assert_eq!(game.send_unit(0, tile)[1..3], [2.0, 2.0]);
        assert_eq!(game.send_unit(2, military)[..3], [0.0, 1.0, 3.0]);
        assert_eq!(game.send_unit(0, Vec2i::new(200, 0))[0], tools::Reason::Outside as i64 as f64);
        assert_eq!(game.send_unit(3, tile)[0], tools::Reason::Unavailable as i64 as f64);
    }

    let status = game.emergency().unwrap();
    assert_eq!(status[6..12], [2.0, 2.0, 1.0, 0.0, 3.0, 1.0]);
    assert_eq!(status.len(), 12 + 3 * 3);
    assert_eq!(status, copy.emergency().unwrap());
    assert_eq!(game.save().unwrap(), copy.save().unwrap());
    game.recall_units();
    assert_eq!(game.emergency().unwrap().len(), 12);
}

/// A riot goes on for as long as nobody comes, and the police end it.
#[test]
fn the_police_end_a_riot() {
    let calls = |police: bool| {
        let mut game = city();
        assert!(game.start_disaster(3, MIDDLE).unwrap());
        game.session.engine.dispatch_capacity = [8, 0, 0];
        let mut now = 0.0;

        for call in 0..3000 {
            if number(&game, DISASTER) == 0 {
                return call;
            }

            if police && let Some(riot) = focus::find_point(&game.session.city) {
                for (x, y) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
                    game.send_unit(0, Vec2i::new(riot.x + x, riot.y + y));
                }
            }

            now += TICK;
            game.advance(TICK, now).unwrap();
        }

        3000
    };
    let (alone, police) = (calls(false), calls(true));
    println!("calls until the end: {alone} alone, {police} with the police");
    assert!(police < alone);
}

#[test]
fn a_reward_becomes_a_tool() {
    let mut game = city();
    // the milestone of 2000 residents
    game.session.city.set_misc_u32(misc::PROGRESSION, 0);
    game.session.city.set_misc_u32(misc::GRANTED_REWARDS, 0);
    let mut game = reopened(&mut game);
    game.set_speed(CHEETAH).unwrap();
    let mut now = 0.0;
    let last = number(&game, AGE) + DAYS_PER_YEAR;
    run(&mut game, &mut now, 10_000, |game| number(game, AGE) >= last);
    let told: Vec<i64> = game
        .events
        .iter()
        .filter(|event| event.kind == Kind::Tool)
        .map(|event| event.values[0])
        .collect();
    let has: Vec<i64> = tools::available(&game.session)
        .into_iter()
        .filter(|(_, has)| *has)
        .map(|(tool, _)| tool)
        .collect();
    println!("tools: {told:?}");
    assert!(told.len() >= 2);
    assert!(told.iter().all(|tool| has.contains(tool)));
}

/// The story of an old power plant has its tile.
#[test]
fn an_old_plant_has_a_place() {
    let mut game = city();
    let mut now = 0.0;
    let city = &mut game.session.city;
    let (record, tile) = plant(city);
    let at = record * sc2microsim_layout::RECORD_SIZE as usize + 1;
    let mut records = city.xmic.data.clone();
    records[at] = 48;
    city.xmic.replace(records);
    let last = number(&game, AGE) + DAYS_PER_YEAR + 30;
    run(&mut game, &mut now, 10_000, |game| number(game, AGE) >= last);
    let stories: Vec<Vec<i64>> = game
        .events
        .iter()
        .filter(|event| event.kind == Kind::News && event.values[0] == 36)
        .map(|event| event.values.clone())
        .collect();
    assert!(
        stories.iter().any(|story| story[2..] == [tile / 128, tile % 128]),
        "{stories:?} {tile}"
    );
}

/// The first power plant among the facilities, and its tile.
fn plant(city: &sc2k_sim::sim::city::City) -> (usize, i64) {
    const COAL: u8 = 0xca;

    city.xmic
        .data
        .chunks_exact(sc2microsim_layout::RECORD_SIZE as usize)
        .enumerate()
        .filter(|(_, facility)| (COAL..=0xce).contains(&facility[0]) || facility[0] == 0xc9)
        .map(|(record, _)| (record, overlay::find(&city.xtxt.data, overlay::facility_id(record as i64), 0)))
        .find(|(_, tile)| *tile >= 0)
        .unwrap()
}

/// A state from before the units ends seven words earlier.
#[test]
fn a_state_without_units_still_resumes() {
    const HASH: usize = 8;
    const UNIT_WORDS: usize = 7 * 8;
    let mut game = city();
    let mut now = 0.0;
    let last = number(&game, AGE) + 40;
    run(&mut game, &mut now, 2000, |game| number(game, AGE) >= last);
    let bytes = game.save().unwrap();
    let mut state = game.save_state(&bytes);
    state.truncate(state.len() - HASH - UNIT_WORDS);
    let hash = state.iter().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3)
    });
    state.extend(hash.to_le_bytes());
    let (resumed, restored) = Game::resume(&bytes, &state, 1).unwrap();
    assert!(restored);
    assert_eq!(resumed.session.engine, game.session.engine);
}

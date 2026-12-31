//! The values that stage 6 of `docs/web-port` adds: the output of the power
//! plants, the land use, and the shortage of power.

use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::infrastructure::power;
use sc2k_sim::sim::random::SimRandom;
use sc2k_web::events::Kind;
use sc2k_web::game::Game;
use sc2k_web::tools::{self, Request, State};
use sc2k_web::{files, statistics};
use std::path::Path;

const EDGE: i64 = 128;
const TICK: f64 = 200.0;
const CHEETAH: i64 = 4;
const PAUSED: i64 = 1;
const AGE: usize = 3;
const QUESTION: usize = 9;
const OUTPUT: usize = 7;
const FIRST_PLANT_TOOL: i64 = 38;

fn city() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(CHEETAH).unwrap();
    game.session.city.set_misc_u32(misc::NO_DISASTERS, 1);

    game
}

/// Run some days, and give the day and the values of each shortage of power.
fn shortages(game: &mut Game, days: i64) -> Vec<(i64, Vec<i64>)> {
    let last = game.status()[AGE] as i64 + days;
    let (mut now, mut found) = (0.0, Vec::new());

    while (game.status()[AGE] as i64) < last {
        if game.status()[QUESTION] != 0.0 {
            game.answer(false).unwrap();
        }

        now += TICK;
        game.advance(TICK, now).unwrap();
        let of_power = game.events.iter().filter(|event| event.kind == Kind::PowerShortage);
        found.extend(of_power.map(|event| (event.day, event.values.clone())));
        game.events.take();
    }

    found
}

fn building(game: &Game, tile: i64) -> i64 {
    game.session.city.building_id(tile / EDGE, tile % EDGE)
}

/// Take all power plants away, as the player does.
fn remove_plants(game: &mut Game) {
    for tile in 0..EDGE * EDGE {
        if !(tiles::HYDRO_POWER_1..=tiles::COAL_POWER).contains(&building(game, tile)) {
            continue;
        }

        let place = Vec2i::new(tile / EDGE, tile % EDGE);
        let request = Request {
            tool: 0,
            start: place,
            finish: place,
            bridge: -1,
            connection: -1,
            underground: false,
            stairs: false,
        };
        assert_eq!(game.build(&request).unwrap().state, State::Ready);
    }
}

#[test]
fn only_the_power_plants_have_an_output() {
    let list = tools::list(&city().session);
    let outputs: Vec<(i64, i64)> = list
        .iter()
        .map(|row| (row[0] as i64, row[OUTPUT] as i64))
        .filter(|(_, output)| *output != 0)
        .collect();
    let expected = [200, 20, 220, 50, 500, 4, 50, 1600, 2500];
    assert_eq!(outputs, (FIRST_PLANT_TOOL..).zip(expected).collect::<Vec<_>>());
}

#[test]
fn the_land_use_counts_the_buildings_of_the_map() {
    let game = city();
    let values = statistics::land_use(&game.session.city).unwrap();
    assert_eq!(values.len(), 22);
    let counts: Vec<i64> = values.iter().step_by(2).map(|count| *count as i64).collect();
    let total: i64 = counts.iter().sum();

    for (count, percent) in counts.iter().zip(values.iter().skip(1).step_by(2)) {
        assert_eq!(*percent as i64, count * 100 / total);
    }

    // the power lines and the plants, counted on the map
    let power = (0..EDGE * EDGE)
        .map(|tile| building(&game, tile))
        .filter(|id| (tiles::POWER_LINE_FIRST..tiles::FIRST_ROAD).contains(id) || (tiles::HYDRO_POWER_1..tiles::CITY_HALL).contains(id))
        .count();
    assert_eq!(counts[1], power as i64);
}

/// The tiles of the map that need power: buildings, without the plants.
fn consumers(game: &Game) -> Vec<Vec2i> {
    (0..EDGE * EDGE)
        .filter(|tile| building(game, *tile) >= tiles::DEVELOPED_FIRST)
        .filter(|tile| !(tiles::HYDRO_POWER_1..=tiles::COAL_POWER).contains(&building(game, *tile)))
        .map(|tile| Vec2i::new(tile / EDGE, tile % EDGE))
        .filter(|tile| game.session.city.is_powerable(tile.x, tile.y))
        .collect()
}

#[test]
fn a_city_without_plants_has_no_power() {
    let mut game = city();
    remove_plants(&mut game);
    let last = game.status()[AGE] as i64;
    let found = shortages(&mut game, 1);
    let all = consumers(&game);
    let place = all[all.len() / 2];
    // the scan is on the second day of a month, and the city begins on the first
    assert_eq!(found, [(last + 1, vec![all.len() as i64, all.len() as i64, place.x, place.y])]);
    // each month tells it again, and the page tells it once
    assert_eq!(shortages(&mut game, 100).len(), 4);
}

#[test]
fn the_shortage_is_what_the_plants_cannot_supply() {
    let mut game = city();
    // the plants of the test city are in several networks, and some are too weak
    let found = shortages(&mut game, 1);
    let mut copy = game.session.city.clone();
    let scan = power::run(&mut copy, &mut SimRandom::new(1));
    let [lacking, dark, x, y] = found[0].1[..] else {
        panic!("four values")
    };
    let tiles = consumers(&game);
    assert!(scan.consumers - scan.supplied_consumers > 0);
    // the wind differs from scan to scan
    assert!((lacking - (tiles.len() as i64 - scan.supplied_consumers)).abs() < 200, "{lacking}");
    assert_eq!(
        dark,
        tiles.iter().filter(|tile| !game.session.city.is_powered(tile.x, tile.y)).count() as i64
    );
    assert!(dark >= lacking && !game.session.city.is_powered(x, y));
}

#[test]
fn the_place_of_a_shortage_turns_with_the_map() {
    let mut game = city();
    let mut now = 0.0;
    let place = |game: &Game| {
        let of_power = game.events.iter().find(|event| event.kind == Kind::PowerShortage);
        of_power.map(|event| Vec2i::new(event.values[2], event.values[3]))
    };

    while place(&game).is_none() {
        now += TICK;
        game.advance(TICK, now).unwrap();
    }

    let before = place(&game).unwrap();
    game.turn(false).unwrap();
    assert_eq!(place(&game), Some(Vec2i::new(EDGE - 1 - before.y, before.x)));
}

#[test]
fn a_city_that_stands_tells_nothing() {
    let mut game = city();
    remove_plants(&mut game);
    game.set_speed(PAUSED).unwrap();

    for call in 0..200 {
        game.advance(TICK, f64::from(call) * TICK).unwrap();
    }

    assert!(game.events.iter().all(|event| event.kind != Kind::PowerShortage));
}

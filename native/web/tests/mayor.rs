//! The approval of the mayor, as the query of a mayor's house shows it, and as
//! the newspaper counts it. Refer to `docs/web-port/stage7-mayor.md` and
//! `docs/web-port/fixes-web.md`.

use sc2k_sim::sim::civic::mayor;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids::MAYOR_HOUSE;
use sc2k_sim::sim::ids::sc2graph_layout as graph;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::overlay;
use sc2k_web::events::Kind;
use sc2k_web::files;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::tools::{Reason, Request, State};
use std::path::Path;

const TICK: f64 = 200.0;
const CHEETAH: i64 = 4;
const AGE: usize = 3;
const DAYS_PER_YEAR: i64 = 300;
const YEARS: i64 = 4;
const MAYOR_HOUSE_TOOL: i64 = 60;
const POLICE_TOOL: i64 = 156;
/// The only facility that the Godot version counts for.
const OLD_FACILITY: i64 = 111;
// the places in query::inspect
const FACILITY_TILE: usize = 19;
const APPROVAL: usize = 22;
/// The least population with a survey. Below it, the count keeps the last value.
const SURVEYED: i64 = 100;

fn fixture() -> Game {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../game/tests/fixtures/cities/generated-128.SC2");

    Game::open(&files::read(&path).unwrap(), 1).unwrap()
}

fn request(tool: i64, [x0, y0, x1, y1]: [i64; 4]) -> Request {
    Request {
        tool,
        start: Vec2i::new(x0, y0),
        finish: Vec2i::new(x1, y1),
        bridge: -1,
        connection: -1,
        underground: false,
        stairs: false,
    }
}

fn fits(game: &mut Game, request: &Request) -> bool {
    let plan = game.plan(request).unwrap();

    plan.state == State::Ready && plan.tiles.iter().all(|tile| tile.reason == Reason::None)
}

/// A new city with a plant, a road, and homes, shops and industry along it.
fn town() -> Game {
    let terrain = Terrain {
        ocean: false,
        river: true,
        hills: 12,
        water: 5,
        trees: 15,
    };
    let mut game = Draft::new(terrain, 3).unwrap().found(1, 1900, "", "").unwrap();
    let edge = game.session.city.map_size;
    let requests = |at: i64| {
        let (x, y) = (at % edge, at / edge);
        [
            (38, [1, 2, 1, 2]),
            (72, [0, 5, 15, 5]),
            (108, [4, 1, 9, 3]),
            (120, [10, 1, 12, 3]),
            (132, [4, 6, 11, 9]),
            (36, [4, 4, 12, 4]),
            (36, [12, 5, 12, 6]),
        ]
        .map(|(tool, [x0, y0, x1, y1])| request(tool, [x + x0, y + y0, x + x1, y + y1]))
    };
    let place = (0..edge * edge)
        .find(|at| requests(*at).iter().all(|request| fits(&mut game, request)))
        .unwrap();

    for request in requests(place) {
        game.build(&request).unwrap();
    }

    game
}

/// Build on the first free site, and give the tile and its facility.
fn build(game: &mut Game, tool: i64) -> (Vec2i, i64) {
    let edge = game.session.city.map_size;
    let site = (0..edge * edge)
        .map(|at| request(tool, [at % edge, at / edge, at % edge, at / edge]))
        .find(|request| fits(game, request))
        .unwrap();
    game.build(&site).unwrap();
    let city = &game.session.city;
    let facility = overlay::facility_at(&city.xtxt.data, city.index_of(site.start.x, site.start.y));

    (site.start, facility)
}

fn allow_rewards(game: &mut Game) {
    game.session.city.set_misc_u32(misc::GRANTED_REWARDS, 0x1ff);
}

fn run_days(game: &mut Game, now: &mut f64, days: i64) {
    let last = game.status()[AGE] as i64 + days;
    game.set_speed(CHEETAH).unwrap();

    for _ in 0..100_000 {
        if game.status()[AGE] as i64 >= last {
            return;
        }

        game.answer(false).ok();
        *now += TICK;
        game.advance(TICK, *now).unwrap();
    }

    panic!("day {last} does not come");
}

/// The approval that the core counts for a copy of the city.
fn counted(game: &mut Game) -> i64 {
    let bytes = game.save().unwrap();
    let state = game.save_state(&bytes);
    let (mut copy, restored) = Game::resume(&bytes, &state, 1).unwrap();
    assert!(restored);
    let session = &mut copy.session;
    let result = mayor::run(&mut session.city, &mut session.randoms.random, session.engine.day.mayor_approval);
    assert!(result.base.ok);

    result.approval
}

/// Query the house after each of some years. Each query shows the count of the
/// core, and the change of the year keeps it.
fn follow(mut game: Game) {
    game.session.city.set_misc_u32(misc::NO_DISASTERS, 1);
    let mut now = 0.0;
    run_days(&mut game, &mut now, DAYS_PER_YEAR);
    allow_rewards(&mut game);
    let (house, facility) = build(&mut game, MAYOR_HOUSE_TOOL);
    assert!(overlay::is_facility(facility) && facility != OLD_FACILITY, "{facility}");
    let mut seen = Vec::new();

    for _ in 0..YEARS {
        run_days(&mut game, &mut now, DAYS_PER_YEAR);
        let population = game.session.city.misc_u32(misc::NORMAL_POPULATION);
        assert!(population >= SURVEYED, "{population}");
        let stored = sc2k_web::query::inspect(&game.session.city, house).unwrap()[APPROVAL] as i64;
        assert_eq!(stored, seen.last().copied().unwrap_or(0));
        let expected = counted(&mut game);
        let shown = game.query(house).unwrap();
        assert_eq!(shown[FACILITY_TILE] as i64, MAYOR_HOUSE);
        assert_eq!(shown[APPROVAL] as i64, expected);
        assert!((1..=100).contains(&expected), "{expected}");
        seen.push(expected);
    }

    println!("facility {facility}, approval {seen:?}");
}

#[test]
fn the_house_of_a_new_city_shows_the_counted_approval() {
    follow(town());
}

#[test]
fn the_house_of_a_grown_city_shows_the_counted_approval() {
    follow(fixture());
}

/// The number 111 is a place in the records, not a kind of building.
#[test]
fn another_building_in_record_60_does_not_count() {
    let mut game = Draft::new(
        Terrain {
            ocean: false,
            river: false,
            hills: 0,
            water: 0,
            trees: 0,
        },
        3,
    )
    .unwrap()
    .found(1, 1900, "", "")
    .unwrap();
    allow_rewards(&mut game);
    let house = build(&mut game, MAYOR_HOUSE_TOOL);
    let first = house.1;
    game.session.city.set_funds(1_000_000);
    let police = (first + 1..=OLD_FACILITY).map(|_| build(&mut game, POLICE_TOOL)).last().unwrap();
    assert_eq!(police.1, OLD_FACILITY);

    let before = game.session.randoms.random.state;
    game.query(police.0).unwrap();
    assert!(game.can_undo() && game.session.randoms.random.state == before);
    game.query(house.0).unwrap();
    assert!(!game.can_undo());
}

fn approval(game: &Game) -> i64 {
    game.session.engine.day.mayor_approval
}

/// The days of the events of a kind, which the game then forgets.
fn days_of(game: &mut Game, kind: Kind) -> Vec<i64> {
    let days = game
        .events
        .iter()
        .filter(|event| event.kind == kind)
        .map(|event| event.day)
        .collect();
    game.events.take();

    days
}

/// A subscribed paper opens in April and August, and each opening counts anew.
#[test]
fn a_subscribed_newspaper_counts_the_approval() {
    for subscribed in [false, true] {
        let mut game = fixture();
        let city = &mut game.session.city;
        city.set_misc_u32(misc::NO_DISASTERS, 1);
        city.set_misc_u32(misc::NEWSPAPER_SUBSCRIPTION, i64::from(subscribed));
        let mut now = 0.0;
        let (mut papers, mut seen) = (Vec::new(), vec![approval(&game)]);

        for _ in 0..DAYS_PER_YEAR {
            run_days(&mut game, &mut now, 1);
            let opened = days_of(&mut game, Kind::Newspaper);

            if !opened.is_empty() {
                seen.push(approval(&game));
            }

            assert_eq!(seen.last(), Some(&approval(&game)), "only a paper counts");
            papers.extend(opened);
        }

        println!("papers on {papers:?}, approval {seen:?}");
        assert_eq!(papers.len(), if subscribed { 2 } else { 0 });
        assert!(seen[1..].iter().all(|approval| (1..=100).contains(approval)));
    }
}

/// The end of a disaster opens a paper in each city. A rise to 80 percent has a notice.
#[test]
fn the_newspaper_after_a_disaster_tells_of_a_high_approval() {
    const FLOOD: i64 = 2;
    const LAND_VALUE: i64 = 6;
    const PARADE: i64 = mayor::PARADE_NOTICE as i64;

    for content in [false, true] {
        let mut game = fixture();
        assert!(game.start_disaster(FLOOD, Vec2i::new(64, 64)).unwrap());

        if content {
            // no other reason counts against so high a value, and no day passes in a disaster
            let at = (LAND_VALUE * graph::VALUES_PER_SERIES * graph::VALUE_SIZE) as usize;
            game.session.city.xgrp.data[at..at + 4].copy_from_slice(&20_000_u32.to_be_bytes());
        }

        let mut now = 0.0;

        for _ in 0..10_000 {
            if game.events.iter().any(|event| event.kind == Kind::DisasterEnd) {
                break;
            }

            assert_eq!(approval(&game), 0);
            now += TICK;
            game.advance(TICK, now).unwrap();
        }

        let told = game
            .events
            .iter()
            .any(|event| event.kind == Kind::Notice && event.values == [PARADE, 0]);
        println!("approval {}", approval(&game));
        assert!(approval(&game) > 0 && told == content && (approval(&game) >= 80) == content);
        assert_eq!(days_of(&mut game, Kind::Newspaper).len(), 1);
    }
}

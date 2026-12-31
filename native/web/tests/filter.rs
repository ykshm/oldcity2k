//! The hidden parts of the picture, and the signs at the connections.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::sc2overlay_layout::CONNECTION_MARKER;
use sc2k_sim::sim::overlay;
use sc2k_view::art::CityArt;
use sc2k_web::connections::{Connection, connections};
use sc2k_web::filter::Filter;
use sc2k_web::game::Game;
use sc2k_web::screen::Screen;
use sc2k_web::tools::{Request, State};
use sc2k_web::{files, statistics};
use std::path::{Path, PathBuf};
use std::sync::Arc;

const EDGE: i64 = 128;
const ROAD: i64 = 72;
const DEMOLISH: i64 = 0;
/// Each part, and some together.
const PARTS: [i32; 9] = [1, 2, 4, 8, 16, 17, 6, 31, 0];

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn graphics() -> PathBuf {
    root().join("packs/standalone-graphics/graphics")
}

fn art() -> CityArt {
    files::masters(&graphics()).unwrap().into_art()
}

fn game() -> Game {
    let path = root().join("game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(1).unwrap();
    game.session.city.set_funds(50_000_000);

    game
}

fn whole(screen: &Screen) -> Rect {
    Rect::new(0, 0, screen.width, screen.height)
}

/// A new screen with the filter from its start.
fn fresh(game: &Game, art: &CityArt, view: usize, filter: Filter) -> Vec<u8> {
    let mut screen = Screen::new(&game.session.city, art, view, false).unwrap();
    screen.hide(filter);
    screen.show(&game.session.city, art, false).unwrap();
    let whole = whole(&screen);

    screen.paint(whole, 0).unwrap()
}

/// The pixels that change are in the rectangles.
fn assert_covered(before: &[u8], now: &[u8], rects: &[Rect], width: i32, note: &str) {
    for (at, (a, b)) in before.chunks_exact(4).zip(now.chunks_exact(4)).enumerate() {
        let (x, y) = (at as i32 % width, at as i32 / width);
        assert!(
            a == b || rects.iter().any(|rect| rect.clip(Rect::new(x, y, 1, 1)).area()),
            "{note}: x {x}, y {y}"
        );
    }
}

fn days(game: &mut Game, days: f64, now: &mut f64) {
    game.set_speed(4).unwrap();
    let last = game.status()[3] + days;

    while game.status()[3] < last {
        *now += 200.0;
        game.advance(200.0, *now).unwrap();

        while game.status()[9] != 0.0 {
            game.answer(false).unwrap();
        }
    }

    game.set_speed(1).unwrap();
}

#[test]
fn a_filter_repaints_what_changes() {
    let art = art();
    let game = game();
    let city = &game.session.city;

    for view in [0, 1] {
        let mut screen = Screen::new(city, &art, view, false).unwrap();
        screen.sync(city, &art, 0, true).unwrap();
        let whole = whole(&screen);
        let plain = screen.paint(whole, 0).unwrap();
        let mut before = plain.clone();

        for parts in PARTS {
            let filter = Filter::from_bits(parts);
            screen.hide(filter);
            // nothing changes before the next sync
            assert!(screen.paint(whole, 0).unwrap() == before);
            let rects = screen.sync(city, &art, 0, true).unwrap();
            let now = screen.paint(whole, 0).unwrap();
            assert!(now == fresh(&game, &art, view, filter), "parts {parts}");
            assert!(now != before, "parts {parts}");
            assert_covered(&before, &now, &rects, whole.w, &format!("parts {parts}"));
            assert!(screen.sync(city, &art, 0, true).unwrap().is_empty());
            before = now;
        }

        assert!(before == plain);
    }
}

#[test]
fn a_filter_stays_while_the_city_changes() {
    let art = art();

    for parts in [1, 2, 4, 16, 31] {
        let filter = Filter::from_bits(parts);
        let mut game = game();
        let mut now = 0.0;
        let mut screen = Screen::new(&game.session.city, &art, 1, false).unwrap();
        screen.hide(filter);
        screen.sync(&game.session.city, &art, 0, true).unwrap();
        let whole = whole(&screen);

        for step in 0..4 {
            match step {
                0 => {
                    // a large building goes, and a road comes
                    let city = game.session.city.clone();
                    for kind in [DEMOLISH, ROAD] {
                        let request = (0..EDGE * (EDGE - 9))
                            .map(|at| (at / EDGE, at % EDGE))
                            .filter(|(x, y)| kind == ROAD || city.building_id(*x, *y) >= 0x8c)
                            .map(|(x, y)| tool(kind, (x, y), if kind == ROAD { (x + 9, y) } else { (x, y) }))
                            .find(|request| game.plan(request).unwrap().state == State::Ready)
                            .unwrap();
                        assert_eq!(game.build(&request).unwrap().state, State::Ready);
                    }
                }
                1 => days(&mut game, 45.0, &mut now),
                2 => {
                    game.turn(true).unwrap();
                    screen.turn(&game.session.city, &art).unwrap();
                }
                _ => days(&mut game, 5.0, &mut now),
            }

            let before = screen.paint(whole, 0).unwrap();
            let rects = screen.sync(&game.session.city, &art, 0, true).unwrap();
            let picture = screen.paint(whole, 0).unwrap();
            assert_covered(&before, &picture, &rects, whole.w, &format!("parts {parts}, step {step}"));

            // the plain maps are up to date below the filter
            let mut other = Screen::new(&game.session.city, &art, 1, false).unwrap();
            other.hide(filter);
            other.show(&game.session.city, &art, false).unwrap();
            other.sync(&game.session.city, &art, 0, true).unwrap();
            assert!(picture == other.paint(whole, 0).unwrap(), "parts {parts}, step {step}");
        }

        screen.hide(Filter::default());
        screen.sync(&game.session.city, &art, 0, true).unwrap();
        let mut plain = Screen::new(&game.session.city, &art, 1, false).unwrap();
        plain.sync(&game.session.city, &art, 0, true).unwrap();
        assert!(screen.paint(whole, 0).unwrap() == plain.paint(whole, 0).unwrap());
    }
}

#[test]
fn the_underground_hides_nothing() {
    let art = art();
    let game = game();
    let city = &game.session.city;
    let mut screen = Screen::new(city, &art, 1, true).unwrap();
    let whole = whole(&screen);
    let under = screen.paint(whole, 0).unwrap();
    screen.hide(Filter::from_bits(31));
    assert!(screen.sync(city, &art, 0, true).unwrap().is_empty());
    assert!(screen.paint(whole, 0).unwrap() == under);

    // back on the ground the filter works
    screen.show(city, &art, false).unwrap();
    assert!(screen.paint(whole, 0).unwrap() == fresh(&game, &art, 1, Filter::from_bits(31)));
    screen.show(city, &art, true).unwrap();
    assert!(screen.paint(whole, 0).unwrap() == under);
}

#[test]
fn animations_go_with_what_they_show() {
    let art = art();
    let game = game();
    let city = &game.session.city;
    let animations = Arc::new(files::animations(&graphics()).unwrap());
    let mut screen = Screen::new(city, &art, 1, false).unwrap();
    screen.animate(animations);
    let whole = whole(&screen);
    let area = |rects: &[Rect]| rects.iter().map(|rect| i64::from(rect.w) * i64::from(rect.h)).sum::<i64>();
    let mut covered = Vec::new();

    for parts in [0, 1, 4, 31] {
        screen.hide(Filter::from_bits(parts));
        screen.sync(city, &art, 0, true).unwrap();
        let rects = screen.animated(whole, 256);
        let (still, later) = (screen.paint(whole, 0).unwrap(), screen.paint(whole, 5).unwrap());
        assert_covered(&still, &later, &rects, whole.w, &format!("parts {parts}"));
        covered.push(area(&rects));
    }

    assert!(covered[2] < covered[0], "{covered:?}");
    assert!(covered[3] < covered[2], "{covered:?}");
}

fn tool(tool: i64, start: (i64, i64), finish: (i64, i64)) -> Request {
    Request {
        tool,
        start: Vec2i::new(start.0, start.1),
        finish: Vec2i::new(finish.0, finish.1),
        bridge: -1,
        connection: 1,
        underground: false,
        stairs: false,
    }
}

#[test]
fn a_connection_has_the_neighbor_of_its_side() {
    let mut game = game();
    assert_eq!(connections(&game.session.city), []);
    let names = |game: &Game| -> Vec<i64> {
        let mut names = vec![0; 4];

        for city in statistics::neighbor_cities(&game.session.city)[1..].chunks_exact(4) {
            names[city[0] as usize] = city[1] as i64;
        }

        names
    };
    // side, digit: the last rule of these wins in a corner
    let places = [
        ((60, 0), 3, 5),
        ((63, 1), 3, 8),
        ((127, 41), 0, 6),
        ((31, 127), 1, 6),
        ((0, 90), 2, 7),
        ((0, 0), 2, 7),
        ((127, 0), 0, 5),
        ((127, 127), 1, 5),
        ((0, 127), 2, 5),
        ((60, 60), 0, 5),
    ];

    for turns in 0..4 {
        let expected = names(&game);
        let mut city = game.session.city.clone();

        for ((x, y), side, digit) in places {
            overlay::write(&mut city.xtxt.data, x * EDGE + y, CONNECTION_MARKER);
            let sign = Connection {
                point: Vec2i::new(x, y),
                side,
                name: expected[side as usize],
                digit,
            };
            assert!(
                connections(&city).contains(&sign),
                "{turns} turns: {sign:?} {:?}",
                connections(&city)
            );
        }

        assert_eq!(connections(&city).len(), places.len());
        game.turn(true).unwrap();
    }
}

#[test]
fn a_built_connection_gets_its_sign() {
    let mut game = game();
    let years = misc::INVENTION_YEARS;
    game.session.city.set_misc_u32(years, 0);
    let built = (0..EDGE).any(|y| {
        let request = tool(ROAD, (EDGE - 4, y), (EDGE - 1, y));
        let ready = game.plan(&request).unwrap().state == State::Ready;

        ready && game.build(&request).unwrap().state == State::Ready && !connections(&game.session.city).is_empty()
    });
    assert!(built);
    let sign = connections(&game.session.city)[0];
    assert_eq!((sign.point.x, sign.side, sign.digit), (EDGE - 1, 0, 5 + sign.point.y % 5));
    assert!(game.undo());
    assert_eq!(connections(&game.session.city), []);
}

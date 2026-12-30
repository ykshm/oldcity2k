//! The turned map: a turn and back changes nothing, and every tool, picture,
//! place and file agrees with the map that was not turned.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::{Rect2i, Vec2i};
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::tools::rotation::rotate_point;
use sc2k_view::art::CityArt;
use sc2k_view::picking;
use sc2k_web::events::{Event, Kind};
use sc2k_web::game::Game;
use sc2k_web::screen::Screen;
use sc2k_web::tools::{Request, State};
use sc2k_web::{data_map, files, statistics};
use std::path::{Path, PathBuf};

const EDGE: i64 = 128;
const HOMES: i64 = 108;
const ROAD: i64 = 72;
const RAIL: i64 = 84;
const POWER_LINE: i64 = 36;
const PIPE: i64 = 48;
const SUBWAY: i64 = 85;
const DEMOLISH: i64 = 0;
const LOWER: i64 = 3;
const RAISE: i64 = 2;
const COAL: i64 = 38;
const BUILDING: usize = 1;
const UNDERGROUND: usize = 24;
const WATERED: u8 = 0x10;
const POWERED: u8 = 0x40;
/// The words of MISC that count the empty tiles and those with rubble.
const RUBBLE_COUNTS: usize = 496;
const WIND: i64 = 43;

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn art() -> CityArt {
    files::masters(&root().join("packs/standalone-graphics/graphics"))
        .unwrap()
        .into_art()
}

fn game() -> Game {
    let path = root().join("game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(1).unwrap();
    game.session.city.set_funds(50_000_000);

    for invention in 0..17 {
        game.session
            .city
            .set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    game
}

fn turned(point: Vec2i, times: usize) -> Vec2i {
    (0..times).fold(point, |point, _| rotate_point(point, EDGE, true))
}

fn picture(game: &Game, art: &CityArt, underground: bool) -> Vec<u8> {
    let mut screen = Screen::new(&game.session.city, art, 1, underground).unwrap();

    screen.paint(Rect::new(0, 0, screen.width, screen.height), 0).unwrap()
}

#[test]
fn four_turns_and_a_turn_back_change_nothing() {
    let art = art();
    let mut game = game();
    let (file, seen) = (game.save().unwrap(), [false, true].map(|under| picture(&game, &art, under)));

    for (first, last, times) in [(true, true, 3), (false, false, 3), (true, false, 1), (false, true, 1)] {
        game.turn(first).unwrap();
        assert!(picture(&game, &art, false) != seen[0]);
        (0..times).for_each(|_| game.turn(last).unwrap());
        assert!(game.save().unwrap() == file);
        assert!([false, true].map(|under| picture(&game, &art, under)) == seen);
    }
}

#[test]
fn an_open_screen_turns() {
    let art = art();
    let mut game = game();

    for (view, underground) in [(0, false), (1, false), (2, false), (2, true)] {
        let mut screen = Screen::new(&game.session.city, &art, view, underground).unwrap();
        screen.sync(&game.session.city, &art, 0, true).unwrap();
        game.turn(view != 1).unwrap();
        screen.turn(&game.session.city, &art).unwrap();
        let mut fresh = Screen::new(&game.session.city, &art, view, underground).unwrap();
        let whole = Rect::new(0, 0, screen.width, screen.height);
        assert!(screen.paint(whole, 0).unwrap() == fresh.paint(whole, 0).unwrap());
        assert!(screen.sync(&game.session.city, &art, 0, true).unwrap().is_empty());

        // an edit repaints the turned picture
        let request = (0..EDGE * EDGE)
            .map(|at| Vec2i::new(at / EDGE, at % EDGE))
            .map(|start| line(if underground { PIPE } else { ROAD }, start, start + Vec2i::new(9, 0)))
            .find(|request| request.finish.x < EDGE && game.plan(request).unwrap().state == State::Ready)
            .unwrap();
        let before = screen.paint(whole, 0).unwrap();
        assert_eq!(game.build(&request).unwrap().state, State::Ready);
        let rects = screen.sync(&game.session.city, &art, 0, true).unwrap();
        let mut fresh = Screen::new(&game.session.city, &art, view, underground).unwrap();
        let (now, expected) = (screen.paint(whole, 0).unwrap(), fresh.paint(whole, 0).unwrap());
        assert!(now == expected);

        for (at, (a, b)) in before.chunks_exact(4).zip(now.chunks_exact(4)).enumerate() {
            let (x, y) = (at as i32 % whole.w, at as i32 / whole.w);
            assert!(
                a == b || rects.iter().any(|rect| rect.clip(Rect::new(x, y, 1, 1)).area()),
                "x {x}, y {y}"
            );
        }

        assert!(game.undo());
    }
}

#[test]
fn a_tile_has_its_place_on_the_turned_screen() {
    let art = art();
    let mut game = game();

    for times in 0..4 {
        let screen = Screen::new(&game.session.city, &art, 2, false).unwrap();
        let mut hidden = 0;

        for at in 0..EDGE * EDGE {
            let (x, y) = ((at / EDGE) as i32, (at % EDGE) as i32);
            let corners = picking::surface_polygon(screen.surface(), x, y);
            let middle = corners
                .iter()
                .fold((0.0, 0.0), |sum, corner| (sum.0 + corner.0 / 4.0, sum.1 + corner.1 / 4.0));

            // a slope can hide the tile behind it
            hidden += i32::from(picking::tile_at(screen.surface(), middle) != Some((x, y)));
        }

        println!("{times} turns: {hidden} hidden tiles");
        assert!(hidden < 400);
        game.turn(true).unwrap();
    }
}

fn line(tool: i64, start: Vec2i, finish: Vec2i) -> Request {
    Request {
        tool,
        start,
        finish,
        bridge: -1,
        connection: -1,
        underground: tool == PIPE || tool == SUBWAY,
        stairs: false,
    }
}

/// The same edits in a city that is turned `times` times, then turned back.
#[test]
fn an_edit_of_a_turned_city_is_the_same_edit() {
    // the reach of each tool, and the width of a building
    // several tiles at once lower and raise the ground in the order of the map,
    // which a turn changes, so these have one
    let edits = [
        (LOWER, (0, 0), 0),
        (RAISE, (0, 0), 0),
        (ROAD, (9, 0), 0),
        (ROAD, (0, 9), 0),
        (RAIL, (0, 9), 0),
        (POWER_LINE, (7, 0), 0),
        (PIPE, (9, 0), 0),
        (SUBWAY, (0, 8), 0),
        (HOMES, (5, 6), 0),
        (COAL, (0, 0), 4),
        (WIND, (0, 0), 1),
        (DEMOLISH, (6, 6), 0),
    ];

    for times in 0..4 {
        let (mut plain, mut other) = (game(), game());
        (0..times).for_each(|_| other.turn(true).unwrap());
        let mut made = 0;

        for (tool, (dx, dy), width) in edits {
            let mut left = 3;

            for at in (0..EDGE * EDGE).step_by(37) {
                let start = Vec2i::new(at / EDGE, at % EDGE);
                let request = line(tool, start, Vec2i::new(start.x + dx, start.y + dy));
                let ready = |game: &mut Game, request: &Request| {
                    let plan = game.plan(request).unwrap();

                    plan.state == State::Ready && plan.notice as i32 == 0 && plan.residents == 0
                };

                if left == 0 || request.finish.x >= EDGE || request.finish.y >= EDGE || !ready(&mut plain, &request) {
                    continue;
                }

                let [mut from, mut to] = [request.start, request.finish].map(|point| turned(point, times));

                if width > 0 {
                    // the tool names one tile of the lot, which is another after a turn
                    let anchor = i64::from(width > 2);
                    let low = Vec2i::new(start.x - anchor, start.y - anchor);
                    let [a, b] = [low, low + Vec2i::new(width - 1, width - 1)].map(|corner| turned(corner, times));
                    to = Vec2i::new(a.x.min(b.x) + anchor, a.y.min(b.y) + anchor);
                    from = to;
                }

                let twin = line(tool, from, to);
                let plan = other.plan(&twin).unwrap();

                // the search for residents reaches one tile more on two sides of a large lot
                if plan.residents != 0 {
                    continue;
                }

                let expected = plain.build(&request).unwrap();
                let done = other.build(&twin).unwrap();
                assert_eq!((plan.state, plan.cost), (done.state, done.cost));
                assert_eq!(
                    (done.state, done.cost),
                    (expected.state, expected.cost),
                    "{times} turns, tool {tool} at {start:?}"
                );
                let tiles = |tiles: &[sc2k_web::tools::Tile], times| {
                    let mut tiles: Vec<_> = tiles
                        .iter()
                        .map(|tile| turned(tile.point, times))
                        .map(|point| (point.x, point.y))
                        .collect();
                    tiles.sort_unstable();
                    tiles
                };
                assert_eq!(tiles(&done.tiles, 0), tiles(&expected.tiles, times));
                let query = |game: &mut Game, point| {
                    let mut values = game.query(point).unwrap();
                    // a road, a rail, a wire, a pipe and a subway have other sprites for each direction
                    values[BUILDING] = f64::from(values[BUILDING] as i64 >= 112);
                    values[UNDERGROUND] = f64::from(values[UNDERGROUND] != 0.0);
                    values
                };
                assert_eq!(query(&mut other, turned(request.finish, times)), query(&mut plain, request.finish));
                left -= 1;
                made += 1;
            }

            assert!(left < 3, "no place for tool {tool}");
        }

        // saved and opened while it is turned
        let file = other.save().unwrap();
        let state = other.save_state(&file);
        let (mut other, whole) = Game::resume(&file, &state, 9).unwrap();
        assert!(whole);
        assert_eq!(other.save().unwrap(), file);
        assert_eq!(
            other.session.city.compass_rotation(),
            (plain.session.city.compass_rotation() + times as i64) & 3,
            "the file keeps the turn"
        );
        (0..times).for_each(|_| other.turn(false).unwrap());
        assert_eq!(differences(&plain, &other), Vec::<String>::new(), "{times} turns, {made} edits");
    }
}

/// A map without what depends on the way through it: the bulldozer clears the
/// rubble that it just made, and too little power or water goes to the first
/// buildings from the source on.
fn settled(id: &str, data: &[u8]) -> Vec<u8> {
    let mut data = data.to_vec();

    match id {
        "XBLD" => data.iter_mut().filter(|tile| (1..=4).contains(*tile)).for_each(|tile| *tile = 0),
        "XBIT" => data.iter_mut().for_each(|flags| *flags &= !(WATERED | POWERED)),
        // how many tiles are empty or have each kind of rubble
        "MISC" => {
            let kinds = RUBBLE_COUNTS..RUBBLE_COUNTS + 20;
            let sum: u32 = data[kinds.clone()]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|word| u32::from_be_bytes(*word))
                .sum();
            data[kinds].fill(0);
            data.extend(sum.to_be_bytes());
        }
        _ => {}
    }

    data
}

/// The maps that differ, with the first places.
fn differences(a: &Game, b: &Game) -> Vec<String> {
    sc2k_sim::sim::city::CHUNK_IDS
        .iter()
        .filter_map(|id| {
            let (a, b): (Option<Vec<u8>>, Option<Vec<u8>>) = [a, b]
                .map(|game| game.session.city.chunk(id).map(|chunk| settled(id, &chunk.data)))
                .into();
            let (a, b): (Vec<u8>, Vec<u8>) = (a?, b?);
            let places: Vec<_> = (0..a.len()).filter(|at| a[*at] != b[*at]).collect();
            let first: Vec<_> = places.iter().take(6).map(|at| (*at, a[*at], b[*at])).collect();

            (!places.is_empty()).then(|| format!("{id}: {} {first:?}", places.len()))
        })
        .collect()
}

#[test]
fn the_maps_sides_and_places_turn() {
    let mut game = game();
    let maps: Vec<Vec<u8>> = (0..data_map::MODES.len())
        .map(|kind| data_map::values(&game.session.city, kind).unwrap())
        .collect();
    let sides = statistics::neighbor_cities(&game.session.city);
    let place = Vec2i::new(10, 100);
    game.start_disaster(1, Vec2i::new(64, 64)).unwrap();
    game.events.take();
    game.send_unit(1, place);
    game.events.push(Kind::Center, 1, vec![10, 100]);
    game.events.push(Kind::News, 1, vec![1, 2, 10, 100]);
    game.events.push(Kind::Sound, 1, vec![1, 2, 3, 10, 100]);
    game.events.push(Kind::DisasterStart, 1, vec![1, 10, 100]);
    game.events.push(Kind::Sound, 1, vec![1, 2, 3, -1, -1]);
    game.session.engine.pending_military_site = Rect2i::from(Vec2i::new(10, 100), Vec2i::new(8, 5));
    game.turn(true).unwrap();

    // counterclockwise: x is the y from before
    let at = rotate_point(place, EDGE, true);
    assert_eq!(at, Vec2i::new(100, 117));
    let events: Vec<Event> = game.events.iter().cloned().collect();
    assert_eq!(events[0].values, [100, 117]);
    assert_eq!(events[1].values, [1, 2, 100, 117]);
    assert_eq!(events[2].values, [1, 2, 3, 100, 117]);
    assert_eq!(events[3].values, [1, 100, 117]);
    assert_eq!(events[4].values, [1, 2, 3, -1, -1], "a sound without a place");
    let site = game.session.engine.pending_military_site;
    assert_eq!((site.position, site.size), (Vec2i::new(100, 110), Vec2i::new(5, 8)));
    let units = game.emergency().unwrap();
    assert!(units.windows(2).any(|pair| pair == [100.0, 117.0]), "{units:?}");

    let now = statistics::neighbor_cities(&game.session.city);

    for (before, after) in sides[1..].chunks(4).zip(now[1..].chunks(4)) {
        // a tile of the high x side is now on the low y side
        let edge = [(127, 5), (5, 127), (0, 5), (5, 0)][before[0] as usize];
        let edge = rotate_point(Vec2i::new(edge.0, edge.1), EDGE, true);
        let side = [edge.x == 127, edge.y == 127, edge.x == 0, edge.y == 0]
            .iter()
            .position(|on| *on)
            .unwrap();
        assert_eq!((after[0] as usize, &after[1..]), (side, &before[1..]));
    }

    let mut quiet = self::game();
    quiet.turn(true).unwrap();

    for (kind, before) in maps.iter().enumerate() {
        let after = data_map::values(&quiet.session.city, kind).unwrap();
        let different = (0..EDGE * EDGE)
            .filter(|at| {
                let point = rotate_point(Vec2i::new(at / EDGE, at % EDGE), EDGE, true);

                before[*at as usize] != after[(point.x * EDGE + point.y) as usize]
            })
            .count();
        assert_eq!(different, 0, "map {kind}");
    }
}

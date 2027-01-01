//! The level tool and the placed water, in the city and in the terrain editor,
//! where they differ from one run of the command. Refer to
//! `docs/web-port/fixes-web.md`.

use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::sc2tile_flags::SALT_WATER;
use sc2k_sim::sim::random::SimRandom;
use sc2k_sim::sim::tools::commands::ToolArgs;
use sc2k_sim::sim::tools::commands::landscape::terrain::{self, TerrainPath};
use sc2k_sim::sim::tools::terrain::{retile_region, set_land_altitude};
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::landscape;
use sc2k_web::tools::{Plan, Reason, Request, State};

const EDGE: i64 = 128;
const LEVEL: i64 = 1;
const WATER: i64 = 13;
const LEVEL_COST: i64 = 25;
/// The strip goes from x 40 to 46 and falls from 8 to 2.
const TOP: (i64, i64) = (40, 60);
const END: (i64, i64) = (46, 60);

/// Flat land without water.
fn draft() -> Draft {
    let terrain = Terrain {
        ocean: false,
        river: false,
        hills: 0,
        water: 0,
        trees: 0,
    };

    Draft::new(terrain, 3).unwrap()
}

fn points([x0, y0, x1, y1]: [i64; 4]) -> Vec<Vec2i> {
    (x0..=x1).flat_map(|x| (y0..=y1).map(move |y| Vec2i::new(x, y))).collect()
}

fn height(city: &City, point: Vec2i) -> i64 {
    city.land_altitude(point.x, point.y)
}

/// A slope over the whole width of the map, above the sea: 8 up to x 40, then
/// 7, 6, 5, 4, 3, and 2 from x 46 on.
fn slope(city: &mut City) {
    city.set_misc_u32(misc::WATER_LEVEL, 0);
    let all: Vec<i64> = (0..EDGE * EDGE).collect();

    for index in &all {
        set_land_altitude(&mut city.altm.data, *index, (48 - index / EDGE).clamp(2, 8));
    }

    let maps = city.maps();
    retile_region(
        maps.altitude,
        maps.buildings,
        maps.terrain,
        maps.zones,
        maps.flags,
        maps.misc,
        &all,
        0,
        EDGE,
    );
}

fn request(tool: i64, start: (i64, i64), finish: (i64, i64)) -> Request {
    Request {
        tool,
        start: Vec2i::new(start.0, start.1),
        finish: Vec2i::new(finish.0, finish.1),
        bridge: -1,
        connection: -1,
        underground: false,
        stairs: false,
    }
}

fn land_request(tool: i64, start: (i64, i64), finish: (i64, i64)) -> landscape::Request {
    landscape::Request {
        tool,
        start: Vec2i::new(start.0, start.1),
        finish: Vec2i::new(finish.0, finish.1),
        brush: 0,
        round: true,
        levels: 0,
        density: 100,
    }
}

/// A city on the slope, with the funds.
fn town(funds: i64) -> Game {
    let mut game = draft().found(1, 1900, "", "").unwrap();
    slope(&mut game.session.city);
    game.session.city.set_funds(funds);

    game
}

fn tiles(plan: &Plan) -> Vec<[i32; 5]> {
    plan.rows()
}

/// The runs of the command that the player made before, and their cost.
fn by_hand(game: &Game, start: (i64, i64), strip: &[Vec2i]) -> (City, i64, i64) {
    let (mut city, mut random) = (game.session.city.clone(), SimRandom::new(game.session.randoms.random.state));
    let arguments = ToolArgs {
        group: 0,
        subtool: LEVEL,
        cost: 0,
        free_mode: false,
    };
    let start = Vec2i::new(start.0, start.1);
    let target = height(&city, start);
    let (mut runs, mut cost) = (0, 0);

    while strip.iter().any(|point| height(&city, *point) != target) {
        let path = TerrainPath {
            start,
            points: strip,
            target_override: -1,
        };
        let result = terrain::apply(&mut city, &arguments, &path, Some(&mut random));
        assert!(result.base.ok);
        cost += result.base.cost;
        runs += 1;
    }

    (city, runs, cost)
}

#[test]
fn one_edit_levels_a_slope_from_each_end() {
    let strip = points([TOP.0, TOP.1, END.0, END.1]);

    for (start, finish) in [(TOP, END), (END, TOP)] {
        let mut game = town(1_000_000);
        let before = game.session.city.clone();
        assert_eq!(
            strip.iter().map(|point| height(&before, *point)).collect::<Vec<_>>(),
            [8, 7, 6, 5, 4, 3, 2]
        );
        let target = height(&before, Vec2i::new(start.0, start.1));
        let (expected, runs, cost) = by_hand(&game, start, &strip);

        let request = request(LEVEL, start, finish);
        let plan = game.plan(&request).unwrap();
        let built = game.build(&request).unwrap();
        let after = &game.session.city;
        let levels: i64 = points([0, 0, EDGE - 1, EDGE - 1])
            .iter()
            .map(|point| (height(&before, *point) - height(after, *point)).abs())
            .sum();
        println!("to {target}: {runs} runs, {levels} levels, ${}", built.cost);

        assert!(strip.iter().all(|point| height(after, *point) == target));
        assert_eq!((plan.state, plan.cost, tiles(&plan)), (State::Ready, built.cost, tiles(&built)));
        assert_eq!(1_000_000 - after.funds(), built.cost);
        assert_eq!([built.cost, built.cost], [levels * LEVEL_COST, cost]);
        assert!(after.altm.data == expected.altm.data && after.xter.data == expected.xter.data);
        assert!(runs > 1 || start == TOP);

        // one undo takes the whole edit back
        assert!(game.undo());
        assert!(game.session.city.altm.data == before.altm.data && game.session.city.funds() == 1_000_000);
        assert!(!game.undo());
    }
}

#[test]
fn the_funds_end_a_level_edit_as_its_plan_says() {
    let mut short = 0;

    for funds in (0..60).map(|count| count * LEVEL_COST) {
        let mut game = town(funds);
        let request = request(LEVEL, END, TOP);
        let plan = game.plan(&request).unwrap();
        let built = game.build(&request).unwrap();
        assert_eq!((plan.state, tiles(&plan)), (built.state, tiles(&built)), "{funds}");

        if plan.state != State::Ready {
            assert_eq!((plan.reason, game.session.city.funds()), (Reason::Funds, funds));
            continue;
        }

        assert_eq!((plan.cost, funds - plan.cost), (built.cost, game.session.city.funds()), "{funds}");
        let even = points([TOP.0, TOP.1, END.0, END.1])
            .iter()
            .all(|point| height(&game.session.city, *point) == 2);
        assert_eq!(plan.notice == Reason::Funds, !even, "{funds}");
        short += i64::from(!even);
    }

    assert!(short > 1, "{short}");
}

#[test]
fn one_edit_of_the_editor_levels_a_slope_from_each_end() {
    for (start, finish) in [(TOP, END), (END, TOP)] {
        let mut game = draft().edit().unwrap();
        slope(&mut game.session.city);
        let before = game.session.city.clone();
        let target = height(&before, Vec2i::new(start.0, start.1));
        let request = land_request(landscape::LEVEL, start, finish);
        let plan = landscape::plan(&game, &request).unwrap();
        let built = landscape::build(&mut game, &request).unwrap();
        assert_eq!((plan.plan.state, tiles(&plan.plan)), (State::Ready, tiles(&built.plan)));
        let strip = points([TOP.0, TOP.1, END.0, END.1]);
        assert!(strip.iter().all(|point| height(&game.session.city, *point) == target));
        assert!(game.undo());
        assert!(game.session.city.altm.data == before.altm.data);
        assert!(!game.undo());
    }
}

/// Land with the salt flag around (20, 20) and (60, 60), and a tile of sea at (20, 24).
fn old_shore(city: &mut City) {
    for point in points([18, 18, 22, 24]).into_iter().chain(points([58, 58, 62, 62])) {
        city.xbit.data[(point.x * EDGE + point.y) as usize] |= SALT_WATER as u8;
    }

    city.xbit.data[(20 * EDGE + 24) as usize] |= 4;
    assert!(city.is_water(20, 24) && city.is_salt_water(20, 24));
}

/// The water that an area or a tile becomes: whether it is salt.
fn flood(editor: bool, area: [i64; 4]) -> Vec<bool> {
    let draft = draft();
    let mut game = if editor {
        draft.edit().unwrap()
    } else {
        draft.found(1, 1900, "", "").unwrap()
    };
    game.session.city.set_funds(1_000_000);
    old_shore(&mut game.session.city);
    let before = game.session.city.xbit.data.clone();
    let [x0, y0, x1, y1] = area;

    if editor {
        let request = land_request(landscape::PLACE_WATER, (x0, y0), (x1, y1));
        assert_eq!(landscape::build(&mut game, &request).unwrap().plan.state, State::Ready);
    } else {
        assert_eq!(game.build(&request(WATER, (x0, y0), (x1, y1))).unwrap().state, State::Ready);
    }

    let city = &game.session.city;
    let salt = points(area)
        .iter()
        .map(|point| {
            assert!(city.is_water(point.x, point.y));
            city.is_salt_water(point.x, point.y)
        })
        .collect();
    assert!(game.undo() && game.session.city.xbit.data == before);

    salt
}

#[test]
fn placed_water_is_salt_only_next_to_the_sea() {
    for editor in [false, true] {
        // the sea is next to it, also across a corner
        assert_eq!(flood(editor, [20, 23, 20, 23]), [true]);
        assert_eq!(flood(editor, [21, 23, 21, 23]), [true]);
        // old sea without water near it
        assert_eq!(flood(editor, [20, 22, 20, 22]), [false]);
        assert_eq!(flood(editor, [58, 58, 62, 62]), [false; 25]);
        // the sea goes on through the new water
        assert_eq!(flood(editor, [20, 20, 20, 23]), [true; 4]);
        // land without the flag was no sea
        assert_eq!(flood(editor, [100, 100, 100, 100]), [false]);
    }
}

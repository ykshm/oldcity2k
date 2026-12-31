//! The terrain editor of a new city: each tool, and the city that starts on the
//! edited terrain.

use sc2k_game::session::Session;
use sc2k_sim::sim::city::CHUNK_IDS;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::landscape::{self, LandPlan, Request};
use sc2k_web::tools::{Mark, Reason, State};

const EDGE: i64 = 128;
const YEAR: i64 = 2000;
/// The land goes no higher than this, and the sea to 31.
const HIGHEST: i64 = 30;

fn draft(ocean: bool, seed: u64) -> Draft {
    let terrain = Terrain {
        ocean,
        river: true,
        hills: 20,
        water: 20,
        trees: 20,
    };

    Draft::new(terrain, seed).unwrap()
}

fn request(tool: i64, start: (i64, i64), finish: (i64, i64), brush: i64) -> Request {
    Request {
        tool,
        start: Vec2i::new(start.0, start.1),
        finish: Vec2i::new(finish.0, finish.1),
        brush,
        round: true,
        levels: 3,
        density: 100,
    }
}

/// One edit of each tool, the sea last.
fn edits() -> Vec<Request> {
    vec![
        request(landscape::RAISE, (60, 60), (64, 62), 0),
        request(landscape::LOWER, (30, 90), (30, 90), 0),
        request(landscape::STRETCH, (0, 0), (90, 40), 0),
        request(landscape::LEVEL, (62, 61), (70, 66), 5),
        request(landscape::PLACE_WATER, (20, 100), (28, 100), 3),
        request(landscape::PLACE_STREAM, (0, 0), (90, 40), 0),
        request(landscape::PLACE_TREES, (100, 20), (108, 24), 4),
        request(landscape::PLACE_FOREST, (40, 40), (50, 50), 15),
        request(landscape::RAISE_SEA, (0, 0), (0, 0), 0),
        request(landscape::LOWER_SEA, (0, 0), (0, 0), 0),
        request(landscape::RAISE_SEA, (0, 0), (0, 0), 0),
    ]
}

fn build(game: &mut Game, request: &Request) -> LandPlan {
    let planned = landscape::plan(game, request).unwrap();
    let built = landscape::build(game, request).unwrap();
    assert_eq!((planned.numbers(), planned.plan.rows()), (built.numbers(), built.plan.rows()));

    built
}

fn chunks(session: &mut Session) -> Vec<Vec<u8>> {
    session.sync_document();

    CHUNK_IDS.iter().map(|id| session.document.payload(id).to_vec()).collect()
}

#[test]
fn each_tool_does_what_its_plan_says() {
    let mut game = draft(true, 7).edit().unwrap();

    for request in edits() {
        let before = game.session.city.clone();
        let funds = game.session.city.funds();
        let random = game.session.randoms.random.state;
        let plan = build(&mut game, &request);
        assert_eq!(plan.plan.state, State::Ready, "{request:?}");
        assert_eq!(game.session.city.funds(), funds);
        let after = &game.session.city;

        // every tile that changes is in the plan, one time
        let mut seen = std::collections::HashSet::new();

        for tile in &plan.plan.tiles {
            assert!(seen.insert((tile.point.x, tile.point.y)), "{request:?}");
        }

        for (x, y) in (0..EDGE).flat_map(|x| (0..EDGE).map(move |y| (x, y))) {
            let facts = |city: &sc2k_sim::sim::city::City| (city.land_altitude(x, y), city.is_water(x, y), city.building_id(x, y));
            let marked = plan
                .plan
                .tiles
                .iter()
                .any(|tile| (tile.point.x, tile.point.y) == (x, y) && tile.mark != Mark::Refused);
            assert_eq!(facts(&before) != facts(after), marked, "{request:?}: {x} {y}");
        }

        // one undo takes back the terrain and the random state
        let rows = landscape::facts(after, true, true);
        assert!(game.undo());
        assert_eq!(game.session.randoms.random.state, random);
        assert!(game.session.city.altm.data == before.altm.data && game.session.city.xbit.data == before.xbit.data);
        assert!(!game.undo());
        build(&mut game, &request);
        assert_eq!(landscape::facts(&game.session.city, true, true), rows);
    }
}

#[test]
fn the_limits_have_their_reasons() {
    let mut game = draft(false, 3).edit().unwrap();
    let mut stretch = request(landscape::STRETCH, (0, 0), (64, 64), 0);
    let from = game.session.city.land_altitude(64, 64);
    stretch.levels = 31;
    let plan = build(&mut game, &stretch);
    assert_eq!((from + plan.levels, game.session.city.land_altitude(64, 64)), (HIGHEST, HIGHEST));

    for (request, reason) in [
        (stretch, Reason::HeightLimit),
        (request(landscape::RAISE, (64, 64), (64, 64), 0), Reason::HeightLimit),
        (request(landscape::RAISE, (128, 0), (0, 0), 0), Reason::Outside),
        (request(landscape::PLACE_TREES, (0, 0), (0, -1), 1), Reason::Outside),
        (request(landscape::LEVEL, (64, 64), (64, 64), 0), Reason::NoChange),
    ] {
        let plan = build(&mut game, &request);
        assert_eq!((plan.plan.state, plan.plan.reason), (State::Refused, reason), "{request:?}");
    }

    let sea = request(landscape::LOWER_SEA, (0, 0), (0, 0), 0);
    (0..32).for_each(|_| drop(build(&mut game, &sea)));
    let plan = build(&mut game, &sea);
    assert_eq!((plan.sea_level, plan.plan.reason), (0, Reason::HeightLimit));

    build(&mut game, &request(landscape::PLACE_WATER, (10, 10), (10, 10), 1));
    let trees = build(&mut game, &request(landscape::PLACE_TREES, (10, 10), (10, 10), 1));
    assert_eq!(trees.plan.reason, Reason::Water);

    assert!(landscape::plan(&game, &request(landscape::RAISE, (1, 1), (1, 1), 1)).is_err());
    assert!(landscape::plan(&game, &request(4, (1, 1), (1, 1), 0)).is_err());
}

/// The Godot version founds the city first and then edits it.
#[test]
fn the_city_is_the_one_that_the_godot_order_makes() {
    for (ocean, seed) in [(true, 7), (false, 8), (true, 9)] {
        let mut draft = draft(ocean, seed);
        let mut expected = draft.found(2, YEAR, "Test", "Mayor").unwrap();
        let mut editor = draft.edit().unwrap();
        let (first, second) = (edits()[..6].to_vec(), edits()[6..].to_vec());

        for request in &first {
            build(&mut expected, request);
            build(&mut editor, request);
        }

        // the editor closes and opens again between the edits
        draft.keep(&mut editor);
        let mut editor = draft.edit().unwrap();

        for request in &second {
            build(&mut expected, request);
            build(&mut editor, request);
        }

        draft.keep(&mut editor);
        let mut city = draft.found(2, YEAR, "Test", "Mayor").unwrap();
        let (now, wanted) = (chunks(&mut city.session), chunks(&mut expected.session));

        for (id, (now, wanted)) in CHUNK_IDS.iter().zip(now.iter().zip(&wanted)) {
            let at = now.iter().zip(wanted).position(|(a, b)| a != b);
            assert!(now == wanted, "{id} at {at:?}, seed {seed}");
        }

        assert_eq!(city.session.randoms.random.state, expected.session.randoms.random.state);
        assert_eq!(city.session.randoms.game.state, expected.session.randoms.game.state);
        assert_eq!(draft.numbers(), landscape::facts(&city.session.city, ocean, true));
    }
}

#[test]
fn lost_edits_change_nothing() {
    let mut draft = draft(true, 5);
    let numbers = draft.numbers();
    let plain = draft.found(1, YEAR, "Test", "Mayor").unwrap().save().unwrap();
    let mut editor = draft.edit().unwrap();
    // the counts of the generator are the counts of the map
    assert_eq!(landscape::facts(&editor.session.city, true, true), numbers);
    build(&mut editor, &edits()[0]);
    assert_eq!(draft.numbers(), numbers);
    assert!(draft.found(1, YEAR, "Test", "Mayor").unwrap().save().unwrap() == plain);

    // no edit, but kept
    let mut editor = draft.edit().unwrap();
    draft.keep(&mut editor);
    assert_eq!(draft.numbers(), numbers);
    assert!(draft.found(1, YEAR, "Test", "Mayor").unwrap().save().unwrap() == plain);
}

#[test]
fn an_edited_and_turned_terrain_starts() {
    let mut draft = draft(false, 11);
    let mut editor = draft.edit().unwrap();
    build(&mut editor, &edits()[7]);
    let trees = |game: &Game| {
        (0..EDGE * EDGE)
            .filter(|at| (tiles::TREE_FIRST..=tiles::TREE_LAST).contains(&game.session.city.building_id(at / EDGE, at % EDGE)))
            .count()
    };
    let planted = trees(&editor);
    editor.turn(true).unwrap();
    let maps = editor.session.city.altm.data.clone();
    let turn = editor.session.city.compass_rotation();
    draft.keep(&mut editor);
    let mut city = draft.found(1, YEAR, "Test", "Mayor").unwrap();
    assert!(city.session.city.altm.data == maps);
    assert_eq!((trees(&city), city.session.city.compass_rotation()), (planted, turn));
    city.save().unwrap();
}

//! The plan of an edit against the edit itself, on many places of a city.

use sc2k_game::state::EngineState;
use sc2k_sim::sim::city::CHUNK_IDS;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::terrain_tile_ids as terrain;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::query::QUERY_VALUES;
use sc2k_web::screen::Screen;
use sc2k_web::tools::{self, Mark, Plan, Question, Reason, Request, State};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

const INVENTIONS: i64 = 17;
const PLENTY: i64 = 50_000_000;
const DEMOLISH: i64 = 0;
const POWER_LINE: i64 = 36;
const COAL: i64 = 38;
const ROAD: i64 = 72;
const HIGHWAY: i64 = 73;
const RAIL: i64 = 84;
const HOMES: i64 = 108;
const PRISON: i64 = 159;

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The test city, paused, with every tool and the funds.
fn game(funds: i64) -> Game {
    let path = root().join("game/tests/fixtures/cities/generated-128.SC2");
    let mut game = Game::open(&files::read(&path).unwrap(), 1).unwrap();
    game.set_speed(1).unwrap();
    let city = &mut game.session.city;
    city.set_funds(funds);
    city.set_misc_u32(misc::GRANTED_REWARDS, 0x1ff);

    for invention in 0..INVENTIONS {
        city.set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    game
}

fn request(tool: i64, start: (i64, i64), finish: (i64, i64)) -> Request {
    Request {
        tool,
        start: Vec2i::new(start.0, start.1),
        finish: Vec2i::new(finish.0, finish.1),
        bridge: -1,
        connection: -1,
        underground: false,
    }
}

type Snapshot = (Vec<Vec<u8>>, [i64; 3], EngineState, u64, u64, bool);

fn snapshot(game: &Game) -> Snapshot {
    let session = &game.session;
    let randoms = &session.randoms;

    (
        CHUNK_IDS
            .iter()
            .map(|id| session.city.chunk(id).map(|chunk| chunk.data.clone()).unwrap_or_default())
            .collect(),
        [randoms.random.state, randoms.lfsr.state, randoms.game.state],
        session.engine.clone(),
        session.revision,
        session.map_revision,
        game.can_undo(),
    )
}

/// Answer each question of the plan with the option `choice` picks.
fn answered(game: &mut Game, mut request: Request, choice: usize) -> (Request, Plan) {
    loop {
        let plan = game.plan(&request).unwrap();

        if plan.state != State::Question {
            return (request, plan);
        }

        let answer = plan.options[choice % plan.options.len()].0;
        match plan.question {
            Question::Bridge => request.bridge = answer,
            Question::Connection => request.connection = answer,
            Question::None => panic!("a question without a kind"),
        }
    }
}

#[test]
fn a_plan_matches_the_edit() {
    let mut game = game(PLENTY);
    let list = tools::list(&game.session);
    let mut state: u64 = 7;
    let mut next = |limit: i64| {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);

        (state >> 33) as i64 % limit
    };
    let mut results = BTreeMap::<(i64, i64), i64>::new();
    let mut reasons = BTreeSet::new();
    let mut questions = [0; 3];
    let (mut undone, mut protests) = (0, 0);

    for round in 0..4000 {
        let row = &list[next(list.len() as i64) as usize];
        let (tool, shape) = (row[0] as i64, row[2] as i64);
        let from = (next(128), next(128));
        // now and then past the edge of the map
        let reach = if shape == 1 { 40 } else { 14 };
        let mut to = (from.0 + next(reach) - reach / 2, from.1 + next(reach) - reach / 2);

        if round % 10 != 0 {
            to = (to.0.clamp(0, 127), to.1.clamp(0, 127));
        }

        let mut request = request(tool, from, to);
        request.underground = tool == DEMOLISH && round % 2 == 0;

        // some edits meet a nearly empty treasury
        if round % 7 == 0 {
            let funds = [0, 30, 700, 5000][next(4) as usize];
            game.session.city.set_funds(funds);
        }

        let before = snapshot(&game);
        let first = game.plan(&request).unwrap();
        let (request, plan) = answered(&mut game, request, round as usize);
        assert!(snapshot(&game) == before, "a plan changed the city: {request:?}");

        if first.state == State::Question {
            questions[first.question as usize] += 1;
            let build = game.build(&Request {
                bridge: -1,
                connection: -1,
                ..request
            });
            assert_eq!(build.unwrap().state, State::Question);
            assert!(snapshot(&game) == before, "a question changed the city: {request:?}");
            assert!(first.tiles.iter().any(|tile| tile.mark == Mark::Placed), "{request:?} {first:?}");

            if let Some(option) = first
                .options
                .iter()
                .find(|option| option.0 == request.bridge.max(request.connection))
                && request.connection == -1
                && plan.state == State::Ready
                && plan.notice == Reason::None
            {
                assert_eq!(option.1, plan.cost, "{request:?}");
            }
        }

        let funds = game.session.city.funds();
        let map: Vec<Vec<u8>> = before.0.clone();
        let done = game.build(&request).unwrap();
        *results.entry((tool, done.state as i64)).or_default() += 1;
        reasons.insert(plan.reason as i64);
        reasons.insert(plan.notice as i64);
        reasons.extend(plan.tiles.iter().map(|tile| tile.reason as i64));

        if done.reason == Reason::Residents {
            assert!(plan.residents > 0);
            protests += 1;
            continue;
        }

        assert_eq!(done.state, plan.state, "{request:?}: {:?} {:?}", plan.reason, done.reason);

        if plan.state == State::Refused {
            assert!(snapshot(&game) == before, "a refused edit changed the city: {request:?}");
            assert_ne!(plan.reason, Reason::None, "{request:?}");

            // the bulldozer and the landscape tools refuse in silence
            if tool >= POWER_LINE {
                assert_eq!(plan.sounds, [501], "{request:?} {:?}", plan.reason);
            }
        } else {
            assert_eq!(done.cost, plan.cost, "{request:?}");
            assert_eq!(funds - game.session.city.funds(), plan.cost, "{request:?}");
            assert!(plan.tiles.iter().any(|tile| tile.mark != Mark::Refused), "{request:?} {plan:?}");
            assert!(snapshot(&game).0 != map);

            if round % 3 == 0 {
                assert!(game.can_undo() && game.undo() && !game.can_undo());
                let after = snapshot(&game);
                assert!(
                    after.0 == before.0 && after.1 == before.1 && after.2 == before.2,
                    "the undo differs: {request:?}"
                );
                undone += 1;
            }
        }

        game.session.city.set_funds(PLENTY);
    }

    println!("tool, state: count {results:?}");
    println!("reasons {reasons:?}");
    println!("questions {questions:?}, undone {undone}, protests {protests}");
    assert!(!reasons.contains(&(Reason::Internal as i64)));

    for row in &list {
        assert!(row[5] == 1.0, "tool {} is not available", row[0]);
    }
}

/// Every error text of the commands that a player can meet has a reason.
#[test]
fn error_texts_have_reasons() {
    // damaged data, or a call that `tools` cannot make
    const INTERNAL: [&str; 19] = [
        "bridge type selection is required",
        "highway bridge type selection is required",
        "neighbor connection confirmation is required",
        "tunnel confirmation choice is invalid",
        "tool is not a linear network tool",
        "tool is not a zoning tool",
        "tool is not a building tool",
        "terrain path is empty",
        "demolish path is empty",
        "landscape path is empty",
        "invalid landscape edit",
        "required altitude data is missing or invalid",
        "required city data is missing or invalid",
        "terrain conflict demolition needs random state",
        "cannot store forest protest news",
        "cannot refresh power after placement",
        "cannot refresh water after placement",
        "cannot refresh power after hydroelectric placement",
        "sign",
    ];
    let folder = root().join("native/core/sim/src/sim/tools/commands");
    let mut folders = vec![folder];
    let mut count = 0;

    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();

            if path.is_dir() {
                folders.push(path);
                continue;
            }

            if ["dispatch.rs", "sign.rs", "scurk_place.rs", "tests.rs"]
                .iter()
                .any(|name| path.ends_with(name))
            {
                continue;
            }

            let source = std::fs::read_to_string(&path).unwrap();

            for call in ["rejected(", "rejected_after_draw(", "failure(", "fail("] {
                for rest in source.split(call).skip(1) {
                    let Some(text) = rest.trim_start().strip_prefix('"').and_then(|rest| rest.split('"').next()) else {
                        continue;
                    };
                    count += 1;
                    assert!(
                        tools::reason_of(text) != Reason::Internal || INTERNAL.contains(&text),
                        "{}: {text}",
                        path.display()
                    );
                }
            }
        }
    }

    assert!(count > 60, "{count} texts");
}

/// Every place where a tool of one kind is ready, in map order.
fn find(game: &mut Game, tool: i64, reach: (i64, i64), wanted: impl Fn(&Plan) -> bool) -> Option<(Request, Plan)> {
    for x in 0..128 - reach.0 {
        for y in 0..128 - reach.1 {
            let request = request(tool, (x, y), (x + reach.0, y + reach.1));
            let plan = game.plan(&request).unwrap();

            if wanted(&plan) {
                return Some((request, plan));
            }
        }
    }

    None
}

#[test]
fn funds_limit_an_edit() {
    let mut rich = game(PLENTY);
    let clear = |plan: &Plan| plan.state == State::Ready && plan.tiles.iter().all(|tile| tile.mark == Mark::Placed);

    for (tool, reach) in [(ROAD, (9, 0)), (HOMES, (4, 4)), (COAL, (0, 0)), (RAIL, (0, 9)), (HIGHWAY, (8, 0))] {
        let (request, plan) = find(&mut rich, tool, reach, clear).unwrap();
        let mut poor = game(plan.cost - 1);
        let before = snapshot(&poor);
        let refused = poor.plan(&request).unwrap();
        assert_eq!((refused.state, refused.reason), (State::Refused, Reason::Funds), "tool {tool}");
        assert_eq!((refused.cost, refused.tiles.len()), (plan.cost, plan.tiles.len()), "tool {tool}");
        assert_eq!(poor.build(&request).unwrap().reason, Reason::Funds);
        assert!(snapshot(&poor) == before);

        let mut exact = game(plan.cost);
        assert_eq!(exact.build(&request).unwrap().state, State::Ready);
        assert_eq!(exact.session.city.funds(), 0);
    }
}

#[test]
fn a_connection_counts_and_undoes() {
    for (tool, commerce) in [(ROAD, true), (RAIL, false)] {
        let mut game = game(PLENTY);
        let connections = |game: &Game| {
            (
                game.session.engine.day.commerce_connections,
                game.session.engine.day.industry_connections,
            )
        };
        let start = connections(&game);
        let mut found = None;

        for y in 0..128 {
            let request = request(tool, (3, y), (0, y));
            let plan = game.plan(&request).unwrap();

            if plan.question == Question::Connection {
                found = Some((request, plan));
                break;
            }
        }

        let (request, plan) = found.expect("a free way to the edge");
        assert_eq!(plan.options.iter().map(|option| option.0).collect::<Vec<_>>(), [1, 0]);
        assert_eq!(plan.options[0].1 - plan.options[1].1, if commerce { 1000 } else { 1500 });
        let yes = Request { connection: 1, ..request };
        assert_eq!(game.build(&yes).unwrap().cost, plan.options[0].1);
        let expected = if commerce { (start.0 + 1, start.1) } else { (start.0, start.1 + 1) };
        assert_eq!(connections(&game), expected);
        assert!(game.undo());
        assert_eq!(connections(&game), start);
    }
}

#[test]
fn residents_refuse_and_the_undo_ends_with_the_day() {
    let mut game = game(PLENTY);
    let (road, _) = find(&mut game, ROAD, (5, 0), |plan| plan.state == State::Ready).unwrap();
    assert_eq!(game.build(&road).unwrap().state, State::Ready);
    game.set_speed(3).unwrap();
    assert!(game.can_undo() && game.undo(), "a new speed keeps the undo");
    assert_eq!(game.session.city.simulation_speed(), 3);
    game.build(&road).unwrap();
    let mut now = 0.0;

    while game.can_undo() {
        now += 200.0;
        game.advance(200.0, now).unwrap();
        assert!(now < 10_000.0);
    }

    assert!(!game.undo());
    game.set_speed(1).unwrap();

    // homes all around a clear site
    let (site, _) = find(&mut game, PRISON, (0, 0), |plan| plan.state == State::Ready && plan.residents < 10).unwrap();
    let at = site.finish;
    let around = request(
        HOMES,
        ((at.x - 8).max(0), (at.y - 8).max(0)),
        ((at.x + 11).min(127), (at.y + 11).min(127)),
    );
    game.build(&around).unwrap();
    let plan = game.plan(&site).unwrap();
    assert!(plan.state == State::Ready && plan.residents > 50, "{} residents", plan.residents);
    let refusals = (0..40)
        .filter(|_| {
            let funds = game.session.city.funds();
            let done = game.build(&site).unwrap();
            let refused = done.reason == Reason::Residents;
            assert!(
                !refused || (done.cost == 0 && game.session.city.funds() == funds && done.sounds == [512]),
                "{done:?} {funds}"
            );
            assert!(refused || game.undo());
            // an undo restores the draw as well
            game.session.randoms.lfsr.next_word();
            refused
        })
        .count();
    println!("{} residents, {refusals} refusals of 40", plan.residents);
    assert!(refusals > 0);
}

#[test]
fn a_query_reads_each_tile() {
    let mut game = game(PLENTY);
    let mut facilities = BTreeSet::new();
    let before = snapshot(&game);

    for x in 0..128 {
        for y in 0..128 {
            let values = game.query(Vec2i::new(x, y)).unwrap();
            assert!(values.len() >= QUERY_VALUES);
            assert_eq!(values[1] as i64, game.session.city.building_id(x, y));

            if values[0] == 1.0 {
                facilities.insert(values[18] as i64);
            }
        }
    }

    println!("facility types {facilities:?}");
    assert!(facilities.len() > 3);

    if !facilities.contains(&12) {
        assert!(snapshot(&game) == before);
    }

    assert!(game.query(Vec2i::new(128, 0)).is_err());
}

#[test]
fn a_bridge_offers_its_types() {
    for (tool, answers) in [(ROAD, vec![-2, 2, 3, 4]), (HIGHWAY, vec![-2, 5])] {
        let mut rich = game(PLENTY);
        let mut seen = BTreeSet::new();

        for (length, span) in [(8, 1), (8, 5), (14, 1)] {
            for (dx, dy) in [(length, 0), (0, length)] {
                let Some((request, plan)) = find(&mut rich, tool, (dx, dy), |plan| {
                    plan.question == Question::Bridge && plan.span >= span
                }) else {
                    continue;
                };
                assert!(plan.span > 0 && plan.tiles.iter().any(|tile| tile.mark == Mark::Placed));
                let mut without = 0;

                for (answer, cost) in &plan.options {
                    let request = Request {
                        bridge: *answer,
                        ..request
                    };
                    let done = rich.build(&request).unwrap();
                    assert_eq!((done.state, done.cost), (State::Ready, *cost), "tool {tool} bridge {answer}");
                    assert_eq!(done.span > 0, *answer >= 0);
                    assert!(rich.undo());
                    seen.insert(*answer);

                    if *answer < 0 {
                        without = *cost;
                    }
                }

                // enough for the road up to the water, not for the bridge
                if without > 0 {
                    let mut poor = game(without);
                    let plan = poor.plan(&request).unwrap();
                    println!(
                        "tool {tool}, funds for the land only: {:?} {:?} {:?}",
                        plan.state, plan.question, plan.notice
                    );
                    let (request, plan) = answered(&mut poor, request, 0);
                    assert_eq!((plan.state, plan.notice, plan.cost), (State::Ready, Reason::BridgeFunds, without));
                    assert_eq!(poor.build(&request).unwrap().cost, without);
                }
            }
        }

        assert!(answers.iter().all(|answer| seen.contains(answer)), "tool {tool}: {seen:?}");
    }
}

/// The painter finds what an edit changes. Pipes have no picture above the ground.
#[test]
fn an_edit_repaints() {
    let art = files::masters(&root().join("packs/standalone-graphics/graphics"))
        .unwrap()
        .into_art();
    let mut game = game(PLENTY);
    let mut screen = Screen::new(&game.session.city, &art, 2).unwrap();
    let list = tools::list(&game.session);

    // the test city has no waterfall
    game.session.city.set_terrain_id(1, 1, terrain::WATERFALL);
    screen.sync(&game.session.city, &art, 0, true).unwrap();

    for row in &list {
        let (tool, shape) = (row[0] as i64, row[2] as i64);
        let reach = [(0, 0), (6, 0), (3, 3)][shape as usize];
        // water hides a change of the ground below it
        let water: Vec<bool> = (0..128 * 128).map(|at| game.session.city.is_water(at / 128, at % 128)).collect();
        let dry = |plan: &Plan| tool >= POWER_LINE || plan.tiles.iter().all(|tile| !water[(tile.point.x * 128 + tile.point.y) as usize]);
        let Some((request, _)) = find(&mut game, tool, reach, |plan| plan.state == State::Ready && dry(plan)) else {
            panic!("no place for tool {tool}");
        };
        let funds = game.session.city.funds();
        let plan = (0..20)
            .map(|_| game.build(&request).unwrap())
            .find(|plan| plan.reason != Reason::Residents)
            .unwrap();
        assert_eq!(plan.state, State::Ready, "tool {tool}");
        assert_eq!(funds - game.session.city.funds(), plan.cost, "tool {tool}");
        let rects = screen.sync(&game.session.city, &art, 0, true).unwrap();
        println!("tool {tool}: {} rects", rects.len());
        assert_eq!(rects.is_empty(), row[6] == 1.0, "tool {tool}");
        assert!(game.undo());
        let back = screen.sync(&game.session.city, &art, 0, true).unwrap();
        assert_eq!(back.is_empty(), row[6] == 1.0, "undo of tool {tool}");
    }
}

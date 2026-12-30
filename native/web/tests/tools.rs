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
const PIPE: i64 = 48;
const SUBWAY: i64 = 85;
const SUBWAY_STATION: i64 = 87;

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
        stairs: false,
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
    let (mut undone, mut protests, mut bends) = (0, 0, 0);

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
        request.stairs = round % 4 == 1;
        let bent = shape == 1 && !request.stairs;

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
            let finish = plan.tiles.iter().find(|tile| tile.point == request.finish);

            // a line with one turn arrives, or the player declined a bridge
            if bent && request.bridge != -2 {
                assert!(plan.tiles.iter().all(|tile| tile.mark != Mark::Refused), "{request:?} {plan:?}");
                assert!(finish.is_some(), "{request:?} {plan:?}");
                bends += i64::from(from.0 != to.0 && from.1 != to.1);
            }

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
    println!("questions {questions:?}, undone {undone}, protests {protests}, turns {bends}");
    assert!(bends > 40);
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
                    let (_, plan) = answered(&mut poor, request, 0);

                    // a bridge past the finish is not a part of the line
                    if plan.state == State::Ready {
                        assert_eq!((plan.notice, plan.cost), (Reason::BridgeFunds, without));
                        assert!(plan.tiles.iter().all(|tile| tile.mark != Mark::Refused));
                    } else {
                        let whole = answered(&mut rich, request, 0).1.cost;
                        assert_eq!((plan.reason, plan.cost), (Reason::Funds, whole));
                    }

                    let request = Request { stairs: true, ..request };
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

/// Around a clear place, every direction of a line with one turn: the turn
/// counts one time, and the city is the same as after one original route.
#[test]
fn a_line_turns_one_time() {
    let mut game = game(PLENTY);

    for (tool, unit) in [(ROAD, 1), (RAIL, 1), (POWER_LINE, 1), (PIPE, 1), (SUBWAY, 1), (HIGHWAY, 2)] {
        // room for each line around the middle
        let clear = |plan: &Plan| plan.state == State::Ready && plan.cost == 13 * 13 * 5;
        let (room, _) = find(&mut game, HOMES, (12, 12), clear).unwrap();
        let middle = ((room.start.x + 6) / 2 * 2, (room.start.y + 6) / 2 * 2);
        let price = tools::list(&game.session).iter().find(|row| row[0] == tool as f64).unwrap()[4] as i64;

        for (dx, dy) in [(4, 2), (2, 4), (-4, 2), (4, -2), (-2, -4), (4, 4), (-4, 4)] {
            let line = request(tool, middle, (middle.0 + dx, middle.1 + dy));
            let before = snapshot(&game);
            let plan = game.plan(&line).unwrap();
            let steps = (dx.abs() + dy.abs()) / unit + 1;
            assert_eq!((plan.state, plan.cost), (State::Ready, steps * price), "{line:?} {plan:?}");
            assert_eq!(plan.tiles.len() as i64, steps * unit * unit);
            let turn = if dx.abs() >= dy.abs() { (dx, 0) } else { (0, dy) };
            let turn = Vec2i::new(middle.0 + turn.0, middle.1 + turn.1);
            assert_eq!(plan.tiles.iter().filter(|tile| tile.point == turn).count(), 1);
            let funds = game.session.city.funds();
            let revision = game.session.revision;
            assert_eq!(game.build(&line).unwrap().cost, plan.cost);
            assert_eq!(funds - game.session.city.funds(), plan.cost);
            assert_eq!(game.session.revision, revision + 1);
            assert!(game.undo());
            assert!(snapshot(&game).0 == before.0, "one undo takes both parts back");
        }

        // the original route turns one time when the ways are one step: along y first
        let (near, far) = (middle, (middle.0 + unit, middle.1 + unit));
        let mut cities = Vec::new();

        for line in [
            Request {
                stairs: true,
                ..request(tool, near, far)
            },
            request(tool, far, near),
        ] {
            assert_eq!(game.build(&line).unwrap().state, State::Ready);
            cities.push(snapshot(&game).0);
            assert!(game.undo());
        }

        assert!(cities[0] == cities[1], "tool {tool}: the turn has another shape");
    }
}

/// A line with an obstacle in either part, or at the turn, leaves the city as it was.
#[test]
fn a_blocked_line_changes_nothing() {
    let mut game = game(PLENTY);
    let clear = |plan: &Plan| plan.state == State::Ready && plan.cost == 13 * 13 * 5;
    let (room, _) = find(&mut game, HOMES, (12, 12), clear).unwrap();
    // the sections of a highway start on even tiles
    let at = |x: i64, y: i64| ((room.start.x + 1) / 2 * 2 + x, (room.start.y + 1) / 2 * 2 + y);

    for tool in [ROAD, RAIL, POWER_LINE, PIPE, SUBWAY, HIGHWAY] {
        let line = request(tool, at(0, 0), at(10, 8));
        let whole = game.plan(&line).unwrap();
        assert_eq!(whole.state, State::Ready);

        for place in [at(0, 0), at(4, 0), at(10, 0), at(10, 4), at(10, 8)] {
            let index = game.session.city.index_of(place.0, place.1) as usize;
            let zone = game.session.city.xzon.data[index];
            // the highway command builds on a base; a building stops it
            game.session.city.xzon.data[index] = if tool == HIGHWAY { 0 } else { 7 };
            let building = std::mem::replace(&mut game.session.city.xbld.data[index], if tool == HIGHWAY { 200 } else { 0 });
            let before = snapshot(&game);
            let plan = game.plan(&line).unwrap();
            let expected = if tool == HIGHWAY { Reason::Occupied } else { Reason::Military };
            assert_eq!(
                (plan.state, plan.reason, plan.cost),
                (State::Refused, expected, 0),
                "{tool} {place:?}"
            );
            let blocked = plan.tiles.iter().find(|tile| tile.point == Vec2i::new(place.0, place.1)).unwrap();
            assert_eq!((blocked.mark, blocked.reason), (Mark::Refused, expected), "{tool} {place:?}");
            assert_eq!(plan.tiles.len(), whole.tiles.len());
            assert_eq!(game.build(&line).unwrap().state, State::Refused);
            assert!(snapshot(&game) == before, "{tool} {place:?}");
            game.session.city.xzon.data[index] = zone;
            game.session.city.xbld.data[index] = building;
        }

        // one dollar short: neither part stays
        game.session.city.set_funds(whole.cost - 1);
        let before = snapshot(&game);
        let plan = game.plan(&line).unwrap();
        assert_eq!((plan.state, plan.reason, plan.cost), (State::Refused, Reason::Funds, whole.cost));
        game.build(&line).unwrap();
        assert!(snapshot(&game) == before);
        game.session.city.set_funds(PLENTY);

        // the line cannot turn on a crossing
        if [ROAD, RAIL, POWER_LINE].contains(&tool) {
            let other = if tool == ROAD { RAIL } else { ROAD };
            game.build(&request(other, at(10, 0), at(10, 3))).unwrap();
            let before = snapshot(&game);
            let plan = game.plan(&line).unwrap();
            assert_eq!((plan.state, plan.reason), (State::Refused, Reason::Occupied), "{tool} {plan:?}");
            game.build(&line).unwrap();
            assert!(snapshot(&game) == before);
            assert!(game.undo());
        }
    }
}

/// The first line of the wanted size and plan on the map.
fn find_line(game: &mut Game, tool: i64, sizes: &[(i64, i64)], wanted: impl Fn(&Request, &Plan) -> bool) -> Option<(Request, Plan)> {
    for (dx, dy) in sizes {
        for x in dx.min(&0).abs()..128 - dx.max(&0) {
            for y in dy.min(&0).abs()..128 - dy.max(&0) {
                let line = request(tool, (x, y), (x + dx, y + dy));
                let plan = game.plan(&line).unwrap();

                if wanted(&line, &plan) {
                    return Some((line, plan));
                }
            }
        }
    }

    None
}

/// The first or the second part crosses water, or both do.
#[test]
fn a_line_with_a_turn_crosses_water() {
    let sizes = [(12, 6), (6, 12), (-12, 6), (6, -12), (24, 14), (14, 24), (24, -14)];
    let wet = |game: &Game, line: &Request| {
        let turn = if (line.finish.x - line.start.x).abs() >= (line.finish.y - line.start.y).abs() {
            Vec2i::new(line.finish.x, line.start.y)
        } else {
            Vec2i::new(line.start.x, line.finish.y)
        };
        let part = |a: Vec2i, b: Vec2i| {
            (a.x.min(b.x)..=a.x.max(b.x))
                .flat_map(|x| (a.y.min(b.y)..=a.y.max(b.y)).map(move |y| (x, y)))
                .any(|(x, y)| game.session.city.is_water(x, y))
        };

        (part(line.start, turn), part(turn, line.finish))
    };

    for tool in [ROAD, HIGHWAY, RAIL, POWER_LINE] {
        for parts in [(true, false), (false, true), (true, true)] {
            let mut game = game(PLENTY);
            let dry = self::game(PLENTY);
            let asks = [ROAD, HIGHWAY].contains(&tool);
            let found = find_line(&mut game, tool, &sizes, |line, plan| {
                wet(&dry, line) == parts && plan.span > 0 && plan.state == if asks { State::Question } else { State::Ready }
            });
            let Some((line, plan)) = found else {
                println!("tool {tool} {parts:?}: no place");
                assert!(parts == (true, true), "tool {tool} {parts:?}");
                continue;
            };
            println!(
                "tool {tool} {parts:?}: {:?} {:?} span {} {:?}",
                line.start, line.finish, plan.span, plan.options
            );
            let options = if asks { plan.options.clone() } else { vec![(-1, plan.cost)] };
            assert!(options.iter().any(|option| option.0 != -2));

            for (answer, cost) in options {
                let line = Request { bridge: answer, ..line };
                let before = snapshot(&game);
                let plan = game.plan(&line).unwrap();
                assert_eq!((plan.state, plan.cost), (State::Ready, cost), "{line:?}");
                assert_eq!(plan.span > 0, answer != -2);
                let funds = game.session.city.funds();
                assert_eq!(game.build(&line).unwrap().cost, cost);
                assert_eq!(funds - game.session.city.funds(), cost);
                assert!(game.undo() && snapshot(&game).0 == before.0);

                // without the funds for the second part or a bridge nothing stays
                game.session.city.set_funds(cost - 1);
                let before = snapshot(&game);
                let plan = game.plan(&line).unwrap();
                assert_eq!(
                    (plan.state, plan.reason, plan.cost),
                    (State::Refused, Reason::Funds, cost),
                    "{line:?}"
                );
                game.build(&line).unwrap();
                assert!(snapshot(&game) == before);
                game.session.city.set_funds(PLENTY);
            }
        }
    }
}

/// A line that turns on a shore, or at the edge of the map, does not go on from the turn.
#[test]
fn a_turn_ends_its_part() {
    for tool in [ROAD, RAIL, POWER_LINE, HIGHWAY] {
        let mut game = game(PLENTY);
        let city = self::game(PLENTY).session.city;
        let step = if tool == HIGHWAY { 2 } else { 1 };
        let shore = find_line(&mut game, tool, &[(6, 4), (-6, 4), (4, 6), (4, -6)], |line, plan| {
            let (dx, dy) = (line.finish.x - line.start.x, line.finish.y - line.start.y);
            let (mut ahead, mut turn) = (line.start, line.start);
            if dx.abs() >= dy.abs() {
                turn.x += dx;
                ahead.x = turn.x + dx.signum() * step;
            } else {
                turn.y += dy;
                ahead.y = turn.y + dy.signum() * step;
            }

            line.start.x % 2 == 0
                && line.start.y % 2 == 0
                && city.index_of(ahead.x, ahead.y) >= 0
                && city.is_water(ahead.x, ahead.y)
                && plan.state == State::Ready
                && plan.span == 0
        });
        let (line, plan) = shore.unwrap_or_else(|| panic!("no shore for tool {tool}"));
        println!("tool {tool}: {:?} {:?} {:?}", line.start, line.finish, plan.cost);
        game.build(&line).unwrap();
        let after = &game.session.city;
        // the water ahead keeps its flag
        let water = |city: &sc2k_sim::sim::city::City| (0..128 * 128).filter(|at| city.is_water(at / 128, at % 128)).count();
        assert_eq!(water(after), water(&city));

        if tool != POWER_LINE {
            let edge = find_line(&mut game, tool, &[(-6, 4), (4, -6)], |line, plan| {
                (line.finish.x == 0 || line.finish.y == 0)
                    && line.start.x > 4
                    && line.start.y > 4
                    && plan.state == State::Ready
                    && plan.tiles.len() as i64 == 11 * if tool == HIGHWAY { 2 } else { 1 } + if tool == HIGHWAY { 2 } else { 0 }
            });
            assert!(edge.is_some(), "tool {tool}: a turn at the edge asks for a connection");
            let leaves = find_line(&mut game, tool, &[(6, -4), (-4, 6)], |_, plan| {
                plan.question == Question::Connection
            });

            if let Some((line, plan)) = leaves {
                let yes = Request { connection: 1, ..line };
                assert_eq!(game.build(&yes).unwrap().cost, plan.options[0].1);
                assert!(game.undo());
            } else {
                println!("tool {tool}: no free way out of the map with a turn");
            }
        }
    }
}

/// The painter finds what an edit changes. Pipes have no picture above the ground.
#[test]
fn an_edit_repaints() {
    let art = files::masters(&root().join("packs/standalone-graphics/graphics"))
        .unwrap()
        .into_art();
    let mut game = game(PLENTY);
    let mut screen = Screen::new(&game.session.city, &art, 2, false).unwrap();
    let mut under = Screen::new(&game.session.city, &art, 2, true).unwrap();
    let list = tools::list(&game.session);

    // the test city has no waterfall
    game.session.city.set_terrain_id(1, 1, terrain::WATERFALL);
    screen.sync(&game.session.city, &art, 0, true).unwrap();
    under.sync(&game.session.city, &art, 0, true).unwrap();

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
        let below = under.sync(&game.session.city, &art, 0, true).unwrap();
        println!("tool {tool}: {} rects, {} below", rects.len(), below.len());
        // a station also stands under the ground
        assert!(!below.is_empty() || row[6] == 0.0 && tool != SUBWAY_STATION, "tool {tool}");
        assert_eq!(rects.is_empty(), row[6] == 1.0, "tool {tool}");
        assert!(game.undo());
        let back = screen.sync(&game.session.city, &art, 0, true).unwrap();
        assert_eq!(back.is_empty(), row[6] == 1.0, "undo of tool {tool}");
        assert_eq!(under.sync(&game.session.city, &art, 0, true).unwrap().is_empty(), below.is_empty());
    }
}

//! Edits a city natively with the code of the web version, as the reference of
//! `docs/web-port/stage3/check_build.cjs`, which makes the same calls.
//!
//! build_city prepare <city file> <output city file>
//! build_city script <city file>
//! build_city turns <city file>
//! build_city run <city file> <script file> <output city file>
//!
//! `prepare` gives a city funds and every tool. `script` prints a script with
//! one place for each tool, and `turns` one with lines that turn, among them
//! refused ones, bridges, and neighbor connections. `run` makes the edits of a script and writes the
//! city. A script line is one of
//!
//!   build <tool> <x0> <y0> <x1> <y1> <bridge> <connection> <underground> [<stairs>]
//!   undo
//!   query <x> <y>
//!   days <count>
//!
//! `run` prints the numbers of each plan, edit and query.

use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::tools::{self, Mark, Plan, Question, Request, State};
use std::path::Path;

const SEED: i64 = 1;
const DELTA_MSEC: f64 = 200.0;
const PAUSED: i64 = 1;
const CHEETAH: i64 = 4;
const FUNDS: i64 = 3_000_000;
const INVENTIONS: i64 = 17;
/// The four gifts and the four parks and houses of the original.
const REWARDS: i64 = 0x1ef;
const AGE: usize = 3;
const QUESTION: usize = 9;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        ["prepare", city, output] => prepare(city, output),
        ["script", city] => script(city),
        ["turns", city] => turns(city),
        ["run", city, script, output] => run(city, script, output),
        _ => Err("usage: build_city prepare|script|turns|run, refer to the source".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn open(city: &str) -> Result<Game, String> {
    Game::open(&files::read(Path::new(city))?, SEED)
}

fn save(game: &mut Game, path: &str) -> Result<(), String> {
    std::fs::write(path, game.save()?).map_err(|error| format!("{path}: {error}"))
}

fn prepare(city: &str, output: &str) -> Result<(), String> {
    let mut game = open(city)?;
    let city = &mut game.session.city;
    city.set_funds(FUNDS);
    city.set_misc_u32(misc::GRANTED_REWARDS, REWARDS);

    for invention in 0..INVENTIONS {
        city.set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    save(&mut game, output)
}

/// Place each tool one after the other, at the first place that takes it.
fn script(city: &str) -> Result<(), String> {
    let mut game = open(city)?;
    game.set_speed(PAUSED)?;
    let edge = game.session.city.map_size;
    let list = tools::list(&game.session);

    for row in &list {
        let (tool, shape) = (row[0] as i64, row[2] as usize);
        // a point, a line over 20 tiles, and a rectangle of 100
        let (dx, dy) = [(0, 0), (19, 0), (9, 9)][shape];
        let found = (0..edge * edge).find_map(|at| {
            let start = Vec2i::new(at % edge, at / edge);
            let request = Request {
                tool,
                start,
                finish: Vec2i::new(start.x + dx, start.y + dy),
                bridge: -1,
                connection: -1,
                underground: false,
                stairs: false,
            };
            let plan = game.plan(&request).ok()?;
            let full = plan.tiles.iter().all(|tile| tile.reason == tools::Reason::None);

            // water hides a change of the ground below it
            let city = &game.session.city;
            let dry = tool >= 12 || plan.tiles.iter().all(|tile| !city.is_water(tile.point.x, tile.point.y));

            (full && dry && plan.state == State::Ready).then_some(request)
        });
        let Some(request) = found else {
            eprintln!("no place for tool {tool}");
            continue;
        };
        println!("{}", line(&request));
        println!("query {} {}", request.finish.x, request.finish.y);
        game.build(&request)?;
    }

    // the first road and highway over water, with each bridge
    for (tool, length) in [(72, 12), (73, 12), (84, 12)] {
        for at in 0..edge * edge {
            let start = Vec2i::new(at % edge, at / edge);
            let mut request = Request {
                tool,
                start,
                finish: Vec2i::new(start.x + length, start.y),
                bridge: -1,
                connection: -1,
                underground: false,
                stairs: false,
            };
            let plan = game.plan(&request)?;

            if plan.span < 3 || plan.tiles.iter().any(|tile| tile.mark != Mark::Placed) || (tool != 84 && plan.question != Question::Bridge)
            {
                continue;
            }

            println!("{}", line(&request));

            for (answer, _) in plan.options {
                request.bridge = answer;
                println!("{}\nundo", line(&request));
            }

            break;
        }
    }

    // the first way to the edge, with each answer
    for tool in [72, 84] {
        for y in 0..edge {
            let mut request = Request {
                tool,
                start: Vec2i::new(4, y),
                finish: Vec2i::new(0, y),
                bridge: -1,
                connection: -1,
                underground: false,
                stairs: false,
            };

            if game.plan(&request)?.question == Question::Connection {
                println!("{}", line(&request));
                request.connection = 0;
                println!("{}\nundo", line(&request));
                request.connection = 1;
                println!("{}", line(&request));
                break;
            }
        }
    }

    Ok(())
}

/// Lines with one turn: for each tool a whole one, a refused one, and those
/// with a bridge in the first or the second part or a neighbor connection.
fn turns(city: &str) -> Result<(), String> {
    let mut game = open(city)?;
    game.set_speed(PAUSED)?;
    let edge = game.session.city.map_size;
    let ways = [(12, 6), (-6, 12), (6, -12), (-12, -6)];

    for (tool, (dx, dy)) in [36, 48, 72, 73, 84, 85].into_iter().flat_map(|tool| ways.map(|way| (tool, way))) {
        let turn = if i64::abs(dx) >= i64::abs(dy) { (dx, 0) } else { (0, dy) };
        let mut kinds = Vec::new();

        for at in 0..edge * edge {
            let start = Vec2i::new(at % edge, at / edge);
            let mut request = Request {
                tool,
                start,
                finish: Vec2i::new(start.x + dx, start.y + dy),
                bridge: -1,
                connection: -1,
                underground: false,
                stairs: false,
            };
            let plan = game.plan(&request)?;
            let wet = (0..=i64::abs(turn.0 + turn.1)).any(|step| {
                let (x, y) = (start.x + turn.0.signum() * step, start.y + turn.1.signum() * step);

                game.session.city.is_water(x, y)
            });
            let kind = (plan.state as i64, plan.question as i64, plan.span > 0, plan.span > 0 && wet);

            if plan.tiles.is_empty() || kinds.contains(&kind) {
                continue;
            }

            kinds.push(kind);

            if plan.question != Question::None {
                println!("{}", line(&request));
            }

            for (answer, _) in plan.options {
                match plan.question {
                    Question::Bridge => request.bridge = answer,
                    _ => request.connection = answer,
                }

                println!("{}\nundo", line(&request));
            }

            // the last one stays
            game.build(&request)?;
            println!("{}", line(&request));
        }
    }

    Ok(())
}

fn line(request: &Request) -> String {
    let Request { tool, start, finish, .. } = request;

    format!(
        "build {tool} {} {} {} {} {} {} {}",
        start.x,
        start.y,
        finish.x,
        finish.y,
        request.bridge,
        request.connection,
        i64::from(request.underground)
    )
}

fn run(city: &str, script: &str, output: &str) -> Result<(), String> {
    let mut game = open(city)?;
    game.set_speed(PAUSED)?;
    let source = String::from_utf8(files::read(Path::new(script))?).map_err(|error| error.to_string())?;
    let mut now = 0.0;

    for text in source.lines().filter(|text| !text.is_empty() && !text.starts_with('#')) {
        let mut words = text.split(' ');
        let command = words.next().unwrap_or_default();
        let numbers: Vec<i64> = words
            .map(|word| word.parse().map_err(|error| format!("{text}: {error}")))
            .collect::<Result<_, String>>()?;
        println!("{text}");

        match (command, &numbers[..]) {
            ("build", &[tool, x0, y0, x1, y1, bridge, connection, underground, ref options @ ..]) => {
                let request = Request {
                    tool,
                    start: Vec2i::new(x0, y0),
                    finish: Vec2i::new(x1, y1),
                    bridge,
                    connection,
                    underground: underground != 0,
                    stairs: options.first() == Some(&1),
                };
                show(&game.plan(&request)?);
                show(&game.build(&request)?);
            }
            ("undo", []) => println!("{}", i32::from(game.undo())),
            ("query", &[x, y]) => println!("{}", join(&game.query(Vec2i::new(x, y))?)),
            ("days", &[days]) => {
                game.set_speed(CHEETAH)?;
                let last = game.status()[AGE] + days as f64;

                while game.status()[AGE] < last {
                    now += DELTA_MSEC;
                    game.advance(DELTA_MSEC, now)?;

                    while game.status()[QUESTION] != 0.0 {
                        game.answer(false)?;
                    }
                }

                game.set_speed(PAUSED)?;
                println!("{}", join(&game.status()));
            }
            _ => return Err(format!("{text}: not a command")),
        }
    }

    save(&mut game, output)
}

fn show(plan: &Plan) {
    println!("{}", join(&plan.numbers()));
    let rows: Vec<f64> = plan.rows().concat().into_iter().map(f64::from).collect();
    println!("{}", join(&rows));
}

fn join(values: &[f64]) -> String {
    values.iter().map(f64::to_string).collect::<Vec<_>>().join(" ")
}

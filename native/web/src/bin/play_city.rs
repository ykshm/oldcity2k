//! Makes and plays a city natively with the code of the web version, as the
//! reference of `docs/web-port/stage4/check_city.cjs`, which makes the same calls.
//!
//! play_city new <graphics folder> <seed> <days> <output city file>
//! play_city run <city file> <days> <output city file>
//!
//! `new` makes a few terrains, starts a city on the last, and builds a
//! small town at the first place that takes it. Both print the events of each
//! call and the status of each month, and write the city and, with `.state`
//! added to the name, the state beside it. Every question is declined.

use sc2k_sim::sim::geom::Vec2i;
use sc2k_web::events::Event;
use sc2k_web::files;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::tools::{Reason, Request, State};
use std::path::Path;

const SEED: i64 = 1;
const DELTA_MSEC: f64 = 200.0;
const PAUSED: i64 = 1;
const CHEETAH: i64 = 4;
const AGE: usize = 3;
const QUESTION: usize = 9;
/// The tool, and its first and last tile: a power plant, a road, homes, shops
/// and industry along it, and a power line that crosses it.
const TOWN: [(i64, [i64; 4]); 7] = [
    (38, [1, 2, 1, 2]),
    (72, [0, 5, 15, 5]),
    (108, [4, 1, 9, 3]),
    (120, [10, 1, 12, 3]),
    (132, [4, 6, 11, 9]),
    (36, [4, 4, 12, 4]),
    (36, [12, 5, 12, 6]),
];

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        ["new", graphics, seed, days, output] => new(graphics, number(seed), number(days), output),
        ["run", city, days, output] => files::read(Path::new(city))
            .and_then(|bytes| Game::open(&bytes, SEED))
            .and_then(|game| run(game, number(days), output)),
        _ => Err("usage: play_city new|run, refer to the source".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn number(text: &str) -> i64 {
    text.parse().unwrap_or(0)
}

fn new(graphics: &str, seed: i64, days: i64, output: &str) -> Result<(), String> {
    let art = files::masters(Path::new(graphics))?.into_art();
    let mut found = None;

    for (at, (ocean, river, hills, water, trees)) in [
        (true, false, 0, 47, 0),
        (true, true, 47, 20, 47),
        (false, false, 25, 0, 5),
        (false, true, 12, 5, 15),
    ]
    .into_iter()
    .enumerate()
    {
        let terrain = Terrain {
            ocean,
            river,
            hills,
            water,
            trees,
        };
        let draft = Draft::new(terrain, seed as u64 + at as u64)?;
        let (pixels, width, height) = draft.picture(&art, 0)?;
        println!("terrain {}", join(&draft.numbers()));
        println!("picture {width} {height} {}", hash(&pixels));
        found = Some(draft);
    }

    let mut game = found.ok_or("No terrain")?.found(1, 1950, "Test Town", "Tester")?;
    game.set_speed(PAUSED)?;
    let edge = game.session.city.map_size;

    let requests = |at: i64| {
        TOWN.map(|(tool, [x0, y0, x1, y1])| Request {
            tool,
            start: Vec2i::new(at % edge + x0, at / edge + y0),
            finish: Vec2i::new(at % edge + x1, at / edge + y1),
            bridge: -1,
            connection: -1,
            underground: false,
            stairs: false,
        })
    };
    let mut fits = |request: &Request| {
        game.plan(request)
            .is_ok_and(|plan| plan.state == State::Ready && plan.tiles.iter().all(|tile| tile.reason == Reason::None))
    };
    let place = (0..edge * edge)
        .find(|at| requests(*at).iter().all(&mut fits))
        .ok_or("No place for the town")?;
    println!("place {place}");

    for request in requests(place) {
        println!("{}", join(&game.build(&request)?.numbers()));
    }

    run(game, days, output)
}

/// Play `days` days, and write the city and its state.
fn run(mut game: Game, days: i64, output: &str) -> Result<(), String> {
    game.set_speed(CHEETAH)?;
    show_events(&mut game);
    let age = |game: &Game| game.status()[AGE] as i64;
    let last = age(&game) + days;
    let mut now = 0.0;

    while age(&game) < last {
        let before = age(&game);
        now += DELTA_MSEC;
        game.advance(DELTA_MSEC, now)?;

        while game.status()[QUESTION] != 0.0 {
            game.answer(false)?;
        }

        show_events(&mut game);

        if age(&game) / 25 != before / 25 {
            println!("status {}", join(&game.status()));
        }
    }

    let city = game.save()?;
    let state = game.save_state(&city);
    let write = |path: &str, bytes: &[u8]| std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"));
    write(output, &city)?;
    write(&format!("{output}.state"), &state)
}

fn show_events(game: &mut Game) {
    for Event { kind, day, values } in game.events.iter() {
        let values: Vec<f64> = values.iter().map(|value| *value as f64).collect();
        println!("{kind:?} {}", join(&[&[*day as f64], &values[..]].concat()));
    }

    game.events.take();
}

fn join(values: &[f64]) -> String {
    values.iter().map(f64::to_string).collect::<Vec<_>>().join(" ")
}

/// FNV-1a over the 32-bit pixels.
fn hash(pixels: &[u8]) -> u32 {
    pixels.chunks_exact(4).fold(0x811c_9dc5, |hash: u32, pixel| {
        (hash ^ u32::from_le_bytes([pixel[0], pixel[1], pixel[2], pixel[3]])).wrapping_mul(0x0100_0193)
    })
}

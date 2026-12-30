//! Runs a city natively with the code of the web version, as the reference of
//! `docs/web-port/stage2/check_web.cjs`, which makes the same calls.
//!
//! simulate_city <graphics folder> <city file> <days> <speed> <output city file> [--events]
//!
//! `--events` first sets a fire to start and turns the automatic budget off, so
//! with 0 days the output is a city that tests both.
//! It passes 200 milliseconds at a time and declines every question. It writes
//! the city at the end, and prints one JSON line for each year and one with
//! the times.

use sc2k_render::Rect;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_web::files;
use sc2k_web::game::Game;
use sc2k_web::screen::{Screen, regions};
use std::path::Path;
use std::time::Instant;

const DELTA_MSEC: f64 = 200.0;
const SEED: i64 = 1;
const FIRE: i64 = 1;
const LARGE: usize = 2;
const REGIONS: [i32; 2] = [256, 512];
const AGE: usize = 3;
const DISASTER_TICKS: usize = 15;

fn main() {
    let mut arguments: Vec<String> = std::env::args().skip(1).collect();
    let events = arguments.last().is_some_and(|argument| argument == "--events");

    if events {
        arguments.pop();
    }

    if arguments.len() != 5 {
        eprintln!("usage: simulate_city <graphics folder> <city file> <days> <speed> <output city file> [--events]");
        std::process::exit(2);
    }

    if let Err(error) = run(&arguments, events) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn run(arguments: &[String], events: bool) -> Result<(), String> {
    let number = |text: &str| text.parse::<i64>().map_err(|error| format!("{text}: {error}"));
    let art = files::masters(Path::new(&arguments[0]))?.into_art();
    let mut game = Game::open(&files::read(Path::new(&arguments[1]))?, SEED)?;
    let days = number(&arguments[2])?;
    game.set_speed(number(&arguments[3])?)?;

    if events {
        let city = &mut game.session.city;
        city.set_misc_u32(misc::DISASTER_TYPE, FIRE);
        city.set_misc_u32(misc::NO_DISASTERS, 0);
        city.set_misc_u32(misc::AUTO_BUDGET, 0);
    }

    if days == 0 {
        return save(&mut game, &arguments[4]);
    }

    let started = Instant::now();
    let mut screen = Screen::new(&game.session.city, &art, LARGE, false)?;
    let open = milliseconds(started);

    let paint: Vec<[f64; 2]> = REGIONS
        .iter()
        .map(|edge| {
            // the first pass fills the tile cache
            paint_all(&mut screen, *edge)?;
            let times = paint_all(&mut screen, *edge)?;

            Ok([mean(&times), times.iter().copied().fold(0.0, f64::max)])
        })
        .collect::<Result<_, String>>()?;
    let mut daily_screen = Screen::new(&game.session.city, &art, LARGE, false)?;

    let first_age = game.status()[AGE] as i64;
    let mut now = 0.0;
    let mut calls = Vec::new();
    let mut syncs = Vec::new();
    let mut dirty = [0; 2];
    let mut repaints = Vec::new();
    let (mut daily_dirty, mut daily_syncs) = (0, Vec::new());
    let (mut answers, mut disaster_ticks) = (0, 0.0);
    let mut age = first_age;
    println!("{:?}", game.status());

    while age < first_age + days {
        now += DELTA_MSEC;
        let started = Instant::now();
        game.advance(DELTA_MSEC, now)?;
        calls.push(milliseconds(started));

        while game.status()[9] != 0.0 {
            game.answer(false)?;
            answers += 1;
        }

        let status = game.status();
        disaster_ticks += status[DISASTER_TICKS];
        let before = age;
        age = status[AGE] as i64;

        // one screen takes the changes after each call, as a page does
        let started = Instant::now();
        let rects = daily_screen.sync(&game.session.city, &art, 0, true)?;
        daily_syncs.push(milliseconds(started));
        daily_dirty += regions(&rects, REGIONS[0], (screen.width, screen.height)).len();

        // the other takes them after each month
        if age / 25 != before / 25 {
            let started = Instant::now();
            let rects = screen.sync(&game.session.city, &art, 0, true)?;
            syncs.push(milliseconds(started));

            for (count, edge) in dirty.iter_mut().zip(REGIONS) {
                *count += regions(&rects, edge, (screen.width, screen.height)).len();
            }

            let edge = REGIONS[0];

            for [column, row] in regions(&rects, edge, (screen.width, screen.height)) {
                let started = Instant::now();
                screen.paint(Rect::new(column * edge, row * edge, edge, edge), 0)?;
                repaints.push(milliseconds(started));
            }
        }

        if age / 300 != before / 300 {
            println!("{status:?}");
        }
    }

    let total: f64 = calls.iter().sum();
    let worst = calls.iter().copied().fold(0.0, f64::max);
    let months = syncs.len() as f64;
    let times = [
        ("calls", calls.len() as f64),
        ("days", (age - first_age) as f64),
        ("answers", f64::from(answers)),
        ("disasterTicks", disaster_ticks),
        ("dayMean", total / (age - first_age) as f64),
        ("callWorst", worst),
        ("open", open),
        ("paint256", paint[0][0]),
        ("paint256Worst", paint[0][1]),
        ("paint512", paint[1][0]),
        ("paint512Worst", paint[1][1]),
        ("syncMean", mean(&syncs)),
        ("repaintMean", mean(&repaints)),
        ("dirty256PerMonth", dirty[0] as f64 / months),
        ("dirty512PerMonth", dirty[1] as f64 / months),
        ("dailySyncMean", mean(&daily_syncs)),
        ("dailyDirty256PerMonth", daily_dirty as f64 / months),
    ];
    println!(
        "{{{}}}",
        times
            .map(|(name, value)| format!("\"{name}\":{}", (value * 1000.0).round() / 1000.0))
            .join(",")
    );

    save(&mut game, &arguments[4])
}

fn save(game: &mut Game, path: &str) -> Result<(), String> {
    std::fs::write(path, game.save()?).map_err(|error| format!("{path}: {error}"))
}

/// Paint every region of the picture. Gives the milliseconds of each.
fn paint_all(screen: &mut Screen, edge: i32) -> Result<Vec<f64>, String> {
    let mut times = Vec::new();

    for y in (0..screen.height).step_by(edge as usize) {
        for x in (0..screen.width).step_by(edge as usize) {
            let started = Instant::now();
            screen.paint(Rect::new(x, y, edge, edge), 0)?;
            times.push(milliseconds(started));
        }
    }

    Ok(times)
}

fn mean(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

fn milliseconds(started: Instant) -> f64 {
    started.elapsed().as_secs_f64() * 1000.0
}

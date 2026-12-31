//! Runs the calls of the budget, the statistics and the disasters natively, as
//! the reference of `docs/web-port/stage4/check_manage.cjs`, which makes the
//! same calls.
//!
//! manage_city prepare <city file> <output city file>
//! manage_city run <city file> <script> <output city file>
//! manage_city show <city file> [<sixteen rates>]
//! manage_city forecast <city file> <years>
//! manage_city land <city file>
//! manage_city values <city file>
//!
//! `prepare` makes a city that gets the offer of a military base on its next
//! day, and the question of the budget each year. A line of a script is
//! a command and its numbers; refer to `Player::command`. `show` prints what the
//! script `godot_budget.gd` prints. `forecast` compares the estimate of each
//! month with the year that followed. `land` prints the land use as
//! `docs/web-port/stage6/godot_land.gd` does. `values` is the reference of
//! `docs/web-port/stage6/check_values.cjs`: the output of the tools, the land
//! use, and the shortage of power, also after all plants are gone.

use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_web::events::Event;
use sc2k_web::finance::{self, ITEMS, Rates};
use sc2k_web::game::Game;
use sc2k_web::tools::{self, Request};
use sc2k_web::{data_map, files, statistics};
use std::path::Path;

const SEED: i64 = 1;
const DELTA_MSEC: f64 = 200.0;
const CHEETAH: i64 = 4;
const MONTHS: i64 = 12;
const DAYS_PER_MONTH: i64 = 25;
const AGE: usize = 3;
const QUESTION: usize = 9;
const ANNUAL_BUDGET: i64 = 1;
/// The milestone before the offer of a military base.
const BEFORE_OFFER: i64 = 3;
const ENOUGH_RESIDENTS: i64 = 70_000;
const OFFER: i64 = 2;
/// The invention of the gas plant, which this city did not see yet.
const GAS: i64 = 0;
const BULLDOZER: i64 = 0;
/// More than a month: the power scan comes once in it.
const DAYS_OF_POWER: i64 = 30;
/// More than a month at any speed.
const MOST_CALLS: usize = 1000;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        ["prepare", city, output] => prepare(city, output),
        ["run", city, script, output] => run(city, script, output),
        ["show", city, ref rates @ ..] => show_city(city, &rates.iter().map(|rate| number(rate)).collect::<Vec<_>>()),
        ["forecast", city, years] => forecast(city, number(years)),
        ["land", city] => open(city).and_then(|game| show_land(&game)),
        ["values", city] => values(city),
        _ => Err("usage: manage_city prepare|run|show|forecast|land|values, refer to the source".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn number(text: &str) -> i64 {
    text.parse().unwrap_or(0)
}

fn open(path: &str) -> Result<Game, String> {
    Game::open(&files::read(Path::new(path))?, SEED)
}

fn write(path: &str, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"))
}

fn prepare(city: &str, output: &str) -> Result<(), String> {
    let mut game = open(city)?;
    let year = game.session.city.current_year();
    let edited = &mut game.session.city;
    edited.set_misc_u32(misc::AUTO_BUDGET, 0);
    edited.set_misc_u32(misc::PROGRESSION, BEFORE_OFFER);
    edited.set_misc_u32(misc::MILITARY_BASE_TYPE, 0);
    edited.set_misc_u32(misc::NO_DISASTERS, 1);
    edited.set_misc_u32(misc::INVENTION_YEARS + GAS * misc::WORD_SIZE, year);
    game.set_speed(CHEETAH)?;
    let mut now = 0.0;

    // the milestones read the residents once in a month: stop before that day
    for _ in 0..MOST_CALLS {
        game.session.city.set_misc_u32(misc::NORMAL_POPULATION, ENOUGH_RESIDENTS);
        let before = game.save()?;
        now += DELTA_MSEC;
        game.advance(DELTA_MSEC, now)?;

        if game.status()[QUESTION] as i64 == OFFER {
            return write(output, &before);
        }
    }

    Err("The offer of a military base did not come".into())
}

struct Player {
    game: Game,
    now: f64,
    rates: Option<Rates>,
    accepts: bool,
}

impl Player {
    /// One call of the clock, and the answers to its questions.
    fn tick(&mut self) -> Result<(), String> {
        self.now += DELTA_MSEC;
        self.game.advance(DELTA_MSEC, self.now)?;

        loop {
            match self.game.status()[QUESTION] as i64 {
                0 => break,
                question => {
                    println!("question {}", join(&self.game.question_facts()));

                    if question == ANNUAL_BUDGET {
                        self.show("asked");
                        self.game.answer_budget(self.rates, false)?;
                    } else {
                        self.game.answer(self.accepts)?;
                    }
                }
            }
        }

        self.show_events();

        Ok(())
    }

    fn show_events(&mut self) {
        for Event { kind, day, values } in self.game.events.iter() {
            let values: Vec<f64> = values.iter().map(|value| *value as f64).collect();
            println!("{kind:?} {}", join(&[&[*day as f64], &values[..]].concat()));
        }

        self.game.events.take();
    }

    fn show(&self, name: &str) {
        let city = &self.game.session.city;
        println!("{name} {}", join(&finance::report(city, &finance::rates(city, self.rates))));
    }

    fn show_all(&self) -> Result<(), String> {
        self.show("budget");
        let city = &self.game.session.city;
        println!("months {}", join(&finance::months(city, &finance::rates(city, self.rates))));
        println!("ordinances {}", join(&finance::ordinance_list(city)?));
        println!("bonds {}", join(&finance::bond_list(city)?));
        println!("graphs {}", join(&statistics::graphs(city)?));
        println!("population {}", join(&statistics::population(city)));
        println!("industries {}", join(&statistics::industries(city)));
        println!("neighbors {}", join(&statistics::neighbor_cities(city)));
        println!("emergency {}", join(&self.game.emergency()?));
        println!("status {}", join(&self.game.status()));

        for kind in 0..data_map::MODES.len() {
            println!("map {kind} {}", hash(&data_map::values(city, kind)?));
        }

        Ok(())
    }

    fn command(&mut self, command: &str, numbers: &[i64]) -> Result<(), String> {
        match (command, numbers) {
            ("speed", [speed]) => self.game.set_speed(*speed)?,
            ("days", [days]) => {
                let last = self.game.status()[AGE] as i64 + days;

                while (self.game.status()[AGE] as i64) < last {
                    self.tick()?;
                }
            }
            ("ticks", [ticks]) => {
                for _ in 0..*ticks {
                    self.tick()?;
                }
            }
            // only the native run knows this one: stop at the question, for the check with Godot
            ("until_budget", []) => {
                while self.game.status()[QUESTION] as i64 != ANNUAL_BUDGET {
                    if self.game.status()[QUESTION] != 0.0 {
                        self.game.answer(self.accepts)?;
                    }

                    self.now += DELTA_MSEC;
                    self.game.advance(DELTA_MSEC, self.now)?;
                }
            }
            ("rates", rates) => self.rates = Some(sixteen(rates)?),
            ("accepts", [accepts]) => self.accepts = *accepts != 0,
            ("set", [automatic]) => self.game.set_budget(self.rates, *automatic != 0)?,
            ("ordinance", [ordinance, enabled]) => self.game.set_ordinance(*ordinance, *enabled != 0)?,
            ("issue", []) => println!("bond {}", self.game.change_bonds(true)?),
            ("repay", []) => println!("bond {}", self.game.change_bonds(false)?),
            ("tax", [industry, rate]) => self.game.set_industry_tax(*industry, *rate)?,
            ("allow", [allow]) => self.game.allow_disasters(*allow != 0),
            ("disaster", [disaster, x, y]) => {
                let started = self.game.start_disaster(*disaster, Vec2i::new(*x, *y))?;
                println!("started {started}");
                self.show_events();
                println!("emergency {}", join(&self.game.emergency()?));
            }
            ("send", [kind, x, y]) => println!("sent {}", join(&self.game.send_unit(*kind as usize, Vec2i::new(*x, *y)))),
            ("recall", []) => self.game.recall_units(),
            ("reopen", []) => {
                let city = self.game.save()?;
                let state = self.game.save_state(&city);
                let (game, restored) = Game::resume(&city, &state, SEED)?;
                self.game = game;
                println!("restored {restored}");
            }
            ("show", []) => self.show_all()?,
            _ => return Err(format!("unknown command {command} {numbers:?}")),
        }

        Ok(())
    }
}

fn sixteen(rates: &[i64]) -> Result<Rates, String> {
    let rates: Vec<i32> = rates.iter().map(|rate| *rate as i32).collect();

    Rates::try_from(rates).map_err(|_| format!("{ITEMS} rates are needed"))
}

fn player(city: &str) -> Result<Player, String> {
    let mut game = open(city)?;
    game.set_speed(CHEETAH)?;

    Ok(Player {
        game,
        now: 0.0,
        rates: None,
        accepts: false,
    })
}

fn run(city: &str, script: &str, output: &str) -> Result<(), String> {
    let mut player = player(city)?;
    let script = std::fs::read_to_string(script).map_err(|error| format!("{script}: {error}"))?;

    for line in script.lines().filter(|line| !line.is_empty() && !line.starts_with('#')) {
        println!("{line}");
        let mut words = line.split(' ');
        let command = words.next().unwrap_or_default();
        player.command(command, &words.map(number).collect::<Vec<_>>())?;
    }

    let city = player.game.save()?;
    let state = player.game.save_state(&city);
    write(output, &city)?;
    write(&format!("{output}.state"), &state)
}

fn show_city(city: &str, rates: &[i64]) -> Result<(), String> {
    let game = open(city)?;
    let city = &game.session.city;
    let rates = if rates.is_empty() { None } else { Some(sixteen(rates)?) };
    let rates = finance::rates(city, rates);

    for (name, values) in [
        ("budget", finance::report(city, &rates)),
        ("months", finance::months(city, &rates)),
        ("ordinances", finance::ordinance_list(city)?),
        ("bonds", finance::bond_list(city)?),
        ("graphs", statistics::graphs(city)?),
        ("population", statistics::population(city)),
        ("industries", statistics::industries(city)),
        ("neighbors", statistics::neighbor_cities(city)),
    ] {
        println!("{name} {}", join(&values));
    }

    Ok(())
}

fn show_land(game: &Game) -> Result<(), String> {
    println!("land {}", join(&statistics::land_use(&game.session.city)?));

    Ok(())
}

fn values(city: &str) -> Result<(), String> {
    let mut player = player(city)?;
    let outputs: Vec<f64> = tools::list(&player.game.session)
        .iter()
        .flat_map(|row| [row[0], row[tools::TOOL_VALUES - 1]])
        .collect();
    println!("outputs {}", join(&outputs));
    show_land(&player.game)?;
    player.command("days", &[DAYS_OF_POWER])?;
    let edge = player.game.session.city.map_size;

    for tile in 0..edge * edge {
        let place = Vec2i::new(tile / edge, tile % edge);

        if (tiles::HYDRO_POWER_1..=tiles::COAL_POWER).contains(&player.game.session.city.building_id(place.x, place.y)) {
            player.game.build(&Request {
                tool: BULLDOZER,
                start: place,
                finish: place,
                bridge: -1,
                connection: -1,
                underground: false,
                stairs: false,
            })?;
        }
    }

    show_land(&player.game)?;
    player.command("days", &[DAYS_OF_POWER])?;

    show_land(&player.game)
}

/// For each year the estimate after each month, and then the year itself. The
/// question of the annual budget comes before the settlement, so the year to
/// date is the whole year there.
fn forecast(city: &str, years: i64) -> Result<(), String> {
    let mut game = open(city)?;
    game.session.city.set_misc_u32(misc::AUTO_BUDGET, 0);
    game.set_speed(CHEETAH)?;
    let mut now = 0.0;
    let mut estimates = Vec::new();
    let mut month = -1;
    let mut left = years;
    const YEAR_TO_DATE: usize = 4;
    const ESTIMATE: usize = 5;

    while left > 0 {
        now += DELTA_MSEC;
        game.advance(DELTA_MSEC, now)?;
        let report = |game: &Game| finance::report(&game.session.city, &finance::rates(&game.session.city, None));

        while game.status()[QUESTION] != 0.0 {
            if game.status()[QUESTION] as i64 == ANNUAL_BUDGET {
                let year = report(&game)[YEAR_TO_DATE];

                if estimates.len() as i64 == MONTHS {
                    println!("year {} actual {year} estimates {}", game.status()[0] - 1.0, join(&estimates));
                    left -= 1;
                }

                estimates.clear();
            }

            game.answer(false)?;
        }

        let age = game.status()[AGE] as i64 / DAYS_PER_MONTH;

        if age != month {
            month = age;
            estimates.push(report(&game)[ESTIMATE]);
        }
    }

    Ok(())
}

fn join(values: &[f64]) -> String {
    values.iter().map(f64::to_string).collect::<Vec<_>>().join(" ")
}

/// FNV-1a over the bytes.
fn hash(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0x811c_9dc5, |hash: u32, byte| (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193))
}

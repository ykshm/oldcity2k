//! Shows the dust, smoke, launches and disasters of a city natively, as the
//! reference of `docs/web-port/stage6/check_effects.cjs`, which makes the same
//! calls.
//!
//! effects_city launch <city file> <output city file>
//! effects_city traffic <city file> <output city file>
//! effects_city sea <output city file>
//! effects_city shake <pixels>
//! effects_city run <graphics folder> <city file> <script> <output city file>
//!
//! `launch` gives a city funds and every tool, builds two launch arcologies,
//! and lets them leave as soon as the time passes. It writes the state too, with
//! the end `.state`, and prints the tile of the one that leaves first. `traffic`
//! adds a plane, sailboats and a train to a city, and `sea` a ship to a new city
//! at the sea. Both let disasters come: without this a plane that crashes just
//! goes. `shake` prints the offsets of an earthquake, rounded, with the greatest
//! distance in pixels. `run` prints what each call of a script gives. Refer to
//! `Player::command` for its lines.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::moving::spawner::spawn_near;
use sc2k_view::art::CityArt;
use sc2k_view::effects::earthquake_offsets;
use sc2k_view::geometry::divisor;
use sc2k_web::files;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::screen::{Screen, regions};
use sc2k_web::tools::{Request, State};
use std::path::Path;

const SEED: i64 = 1;
const REGION: i32 = 64;
const PAUSED: i64 = 1;
const FUNDS: i64 = 50_000_000;
const INVENTIONS: i64 = 17;
const LAUNCH_TOOL: i64 = 68;
const QUESTION: usize = 9;
/// The speed that the script of the launch uses too.
const LAUNCH_SPEED: i64 = 3;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let arguments: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let result = match arguments[..] {
        ["launch", city, output] => launch(city, output),
        ["traffic", city, output] => traffic(city, output),
        ["sea", output] => sea(output),
        ["shake", pixels] => shake(pixels),
        ["run", graphics, city, script, output] => run(graphics, city, script, output),
        _ => Err("usage: effects_city launch|traffic|sea|shake|run, refer to the source".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn save(game: &mut Game, output: &str) -> Result<(), String> {
    let write = |path: &str, bytes: &[u8]| std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"));
    let file = game.save()?;
    write(&format!("{output}.state"), &game.save_state(&file))?;

    write(output, &file)
}

fn request(tool: i64, start: Vec2i, finish: Vec2i) -> Request {
    Request {
        tool,
        start,
        finish,
        bridge: -1,
        connection: -1,
        underground: false,
        stairs: false,
    }
}

fn launch(city: &str, output: &str) -> Result<(), String> {
    let mut game = Game::open(&files::read(Path::new(city))?, SEED)?;
    let city = &mut game.session.city;
    city.set_funds(FUNDS);

    for invention in 0..INVENTIONS {
        city.set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    let [x, y] = game.center().map(i64::from);
    let edge = game.session.city.map_size;
    let mut tiles: Vec<Vec2i> = (0..edge * edge).map(|at| Vec2i::new(at / edge, at % edge)).collect();
    tiles.sort_by_key(|tile| (tile.x - x).pow(2) + (tile.y - y).pow(2));
    let mut built = 0;

    for tile in tiles {
        if game.build(&request(LAUNCH_TOOL, tile, tile))?.state == State::Ready {
            built += 1;

            if built == 2 {
                break;
            }
        }
    }

    if built < 2 {
        return Err("There is no place for two launch arcologies".into());
    }

    game.session.engine.arcology_launch_active = true;
    save(&mut game, output)?;

    // chance decides which one leaves first: see what happens in the saved city
    let (mut game, _) = Game::resume(
        &files::read(Path::new(output))?,
        &files::read(Path::new(&format!("{output}.state")))?,
        SEED,
    )?;
    game.set_speed(LAUNCH_SPEED)?;

    for step in 1..100 {
        game.advance(100.0, f64::from(step) * 100.0)?;

        if let Some(event) = game
            .events
            .take_effects()
            .iter()
            .flatten()
            .find(|event| event.kind == "launch_arcology")
        {
            println!("{} {}", event.point.0, event.point.1);

            return Ok(());
        }
    }

    Err("No launch arcology leaves".into())
}

/// Kinds of `spawn_near`: 1 a plane, 2 a ship, 3 sailboats and 4 a train.
fn add(game: &mut Game, kind: i64) -> bool {
    let edge = game.session.city.map_size;
    let points: Vec<Vec2i> = (0..edge * edge).map(|at| Vec2i::new(at / edge, at % edge)).collect();
    let session = &mut game.session;
    let randoms = &mut session.randoms;
    let (_, count, _) = spawn_near(
        &mut session.city,
        kind,
        &points,
        Vec2i::new(edge / 2, edge / 2),
        &mut randoms.random,
        &mut randoms.lfsr,
        &mut randoms.game,
    );

    count > 0
}

fn traffic(city: &str, output: &str) -> Result<(), String> {
    let mut game = Game::open(&files::read(Path::new(city))?, SEED)?;
    game.session.city.set_funds(FUNDS);
    game.allow_disasters(true);

    for kind in [1, 3, 4] {
        if !add(&mut game, kind) {
            return Err(format!("There is no place for the moving object {kind}"));
        }
    }

    save(&mut game, output)
}

fn sea(output: &str) -> Result<(), String> {
    let terrain = Terrain {
        ocean: true,
        river: true,
        hills: 12,
        water: 5,
        trees: 15,
    };
    let mut game = Draft::new(terrain, SEED as u64)?.found(1, 1950, "Test", "Test")?;
    game.allow_disasters(true);

    // it comes from one of the four sides, and not each one has the sea
    if (0..100).any(|_| add(&mut game, 2)) {
        save(&mut game, output)
    } else {
        Err("There is no place for a ship".into())
    }
}

fn shake(pixels: &str) -> Result<(), String> {
    let distance: f64 = pixels.parse().map_err(|error| format!("{pixels}: {error}"))?;

    for (x, y) in earthquake_offsets() {
        println!("{} {}", (x * distance).round() as i64, (y * distance).round() as i64);
    }

    Ok(())
}

struct Player {
    game: Game,
    art: CityArt,
    screens: Vec<Screen>,
    /// The part of the picture that the script looks at, in large pixels.
    window: Rect,
    now: f64,
}

impl Player {
    fn command(&mut self, command: &str, numbers: &[i64]) -> Result<(), String> {
        let point = |at: usize| Vec2i::new(numbers[at], numbers[at + 1]);

        match (command, numbers) {
            ("allow", [allow]) => self.game.allow_disasters(*allow != 0),
            // look at a tile: the window lies around its top corner
            ("look", [x, y]) => {
                let corners = sc2k_view::picking::surface_polygon(self.screens[0].surface(), *x as i32, *y as i32);
                let (middle, top) = (corners[0].0 as i32 & !3, corners[0].1 as i32 & !3);
                self.window = Rect::new(middle - 400, top - 600, 800, 1000);
            }
            ("build", [tool, _, _, _, _]) => {
                let plan = self.game.build(&request(*tool, point(1), point(3)))?;
                println!("{}", plan.state as i32);
            }
            ("disaster", [disaster, _, _]) => println!("{}", i32::from(self.game.start_disaster(*disaster, point(1))?)),
            // steps of 100 milliseconds, each with a picture in each size
            ("play", [steps, speed]) => {
                self.game.set_speed(*speed)?;

                for step in 0..*steps {
                    self.now += 100.0;
                    self.game.advance(100.0, self.now)?;

                    while self.game.status()[QUESTION] != 0.0 {
                        self.game.answer(false)?;
                    }

                    self.show(step)?;
                }

                self.game.set_speed(PAUSED)?;
            }
            ("turn", [counter_clockwise]) => {
                self.game.turn(*counter_clockwise != 0)?;

                for screen in &mut self.screens {
                    screen.turn(&self.game.session.city, &self.art)?;
                }
            }
            ("reopen", []) => {
                let city = self.game.save()?;
                let state = self.game.save_state(&city);
                self.game = Game::resume(&city, &state, SEED)?.0;
                self.open()?;
            }
            _ => return Err("not a command".into()),
        }

        Ok(())
    }

    fn open(&mut self) -> Result<(), String> {
        self.screens = (0..3)
            .map(|view| Screen::new(&self.game.session.city, &self.art, view, false))
            .collect::<Result<_, _>>()?;

        Ok(())
    }

    fn show(&mut self, phase: i64) -> Result<(), String> {
        let art = &self.art;
        let sizes: Vec<(i32, i32)> = self.screens.iter().map(|screen| (screen.width, screen.height)).collect();
        let mut line = Vec::new();

        // the order of the page: the building goes, and then its dust begins
        for (screen, size) in self.screens.iter_mut().zip(&sizes) {
            let rects = screen.sync(&self.game.session.city, art, phase, true)?;
            line.push(regions(&rects, REGION, *size).len().to_string());
        }

        let started = self.game.events.take_effects();

        for screen in &mut self.screens {
            screen.start_effects(&started, art, self.now);
        }

        for (view, screen) in self.screens.iter_mut().enumerate() {
            let played = regions(&screen.play_effects(self.now)?, REGION, sizes[view]).len();
            let part = divisor(view);
            let Rect { x, y, w, h } = self.window;
            let pixels = screen.paint(Rect::new(x / part, y / part, w / part, h / part), 0)?;
            line.push(format!("{played} {}", hash(&pixels)));
        }

        println!("{}", line.join(" "));

        Ok(())
    }
}

fn run(graphics: &str, city: &str, script: &str, output: &str) -> Result<(), String> {
    let file = files::read(Path::new(city))?;
    let game = match std::fs::read(format!("{city}.state")) {
        Ok(state) => Game::resume(&file, &state, SEED)?.0,
        Err(_) => Game::open(&file, SEED)?,
    };
    let mut player = Player {
        game,
        art: files::masters(Path::new(graphics))?.into_art(),
        screens: Vec::new(),
        window: Rect::new(0, 0, 4, 4),
        now: 0.0,
    };
    player.game.set_speed(PAUSED)?;
    player.open()?;
    let source = String::from_utf8(files::read(Path::new(script))?).map_err(|error| error.to_string())?;

    for line in source.lines().filter(|line| !line.is_empty() && !line.starts_with('#')) {
        println!("> {line}");
        let mut words = line.split(' ');
        let command = words.next().unwrap_or_default();
        let numbers: Vec<i64> = words
            .map(|word| word.parse().map_err(|error| format!("{line}: {error}")))
            .collect::<Result<_, String>>()?;
        player.command(command, &numbers).map_err(|error| format!("{line}: {error}"))?;
    }

    save(&mut player.game, output)
}

/// FNV-1a.
fn hash(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0x811c_9dc5, |hash: u32, byte| (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193))
}

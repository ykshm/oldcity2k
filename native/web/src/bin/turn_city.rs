//! Turns, animates and names a city natively, as the reference of
//! `docs/web-port/stage5/check_turn.cjs`, which makes the same calls.
//!
//! turn_city <city file> <output city file>
//! turn_city <graphics folder> <city file> <script> <output city file>
//!
//! The first form gives a city funds and every tool. The second one runs a
//! script and prints what each call gives. The state goes beside the city, with the end `.state`. The script is
//! `docs/web-port/stage5/turn.txt`. Refer to `Player::command` for its lines.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_view::art::CityArt;
use sc2k_view::picking;
use sc2k_web::game::Game;
use sc2k_web::graphics::Animations;
use sc2k_web::screen::Screen;
use sc2k_web::tools::{Plan, Request};
use sc2k_web::{data_map, files, names, statistics};
use std::path::Path;
use std::sync::Arc;

const SEED: i64 = 1;
const DELTA_MSEC: f64 = 200.0;
const PAUSED: i64 = 1;
const CHEETAH: i64 = 4;
const FUNDS: i64 = 50_000_000;
const INVENTIONS: i64 = 17;
const REWARDS: i64 = 0x1ff;
const AGE: usize = 3;
const QUESTION: usize = 9;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let result = match &arguments[..] {
        [graphics, city, script, output] => run(graphics, city, script, output),
        [city, output] => prepare(city, output),
        _ => Err("usage: turn_city <graphics folder> <city file> <script> <output city file>".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn write(path: &str, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"))
}

fn prepare(city: &str, output: &str) -> Result<(), String> {
    let mut game = Game::open(&files::read(Path::new(city))?, SEED)?;
    let city = &mut game.session.city;
    city.set_funds(FUNDS);
    city.set_misc_u32(misc::GRANTED_REWARDS, REWARDS);

    for invention in 0..INVENTIONS {
        city.set_misc_u32(misc::INVENTION_YEARS + invention * misc::WORD_SIZE, 0);
    }

    write(output, &game.save()?)
}

struct Player {
    game: Game,
    art: CityArt,
    animations: Arc<Animations>,
    screens: [Option<Screen>; 3],
    underground: bool,
    now: f64,
}

impl Player {
    fn screen(&mut self, view: i64) -> Result<&mut Screen, String> {
        self.screens[view as usize].as_mut().ok_or("The view is not open".into())
    }

    fn command(&mut self, command: &str, numbers: &[i64], text: &str) -> Result<(), String> {
        let point = |at: usize| Vec2i::new(numbers[at], numbers[at + 1]);

        match (command, numbers) {
            ("open", [view]) => {
                let mut screen = Screen::new(&self.game.session.city, &self.art, *view as usize, self.underground)?;
                screen.animate(self.animations.clone());
                self.screens[*view as usize] = Some(screen);
            }
            ("under", [under]) => {
                self.underground = *under != 0;

                for screen in self.screens.iter_mut().flatten() {
                    screen.show(&self.game.session.city, &self.art, self.underground)?;
                }
            }
            ("turn", [counter_clockwise]) => {
                self.game.turn(*counter_clockwise != 0)?;

                for screen in self.screens.iter_mut().flatten() {
                    screen.turn(&self.game.session.city, &self.art)?;
                }
            }
            ("sync", [view]) => {
                let Self { screens, game, art, .. } = self;
                let screen = screens[*view as usize].as_mut().ok_or("The view is not open")?;
                let rects = screen.sync(&game.session.city, art, 0, true)?;
                let regions = sc2k_web::screen::regions(&rects, 256, (screen.width, screen.height));
                println!("{}", join(&regions.concat().into_iter().map(f64::from).collect::<Vec<_>>()));
            }
            ("paint", [view, frame]) => {
                let screen = self.screen(*view)?;
                println!("{}", hash(&screen.paint(Rect::new(0, 0, screen.width, screen.height), *frame)?));
            }
            ("animated", [view, x, y, width, height]) => {
                let area = Rect::new(*x as i32, *y as i32, *width as i32, *height as i32);
                let rects = self.screen(*view)?.animated(area, 256);
                let values: Vec<f64> = rects
                    .iter()
                    .flat_map(|rect| [rect.x, rect.y, rect.w, rect.h])
                    .map(f64::from)
                    .collect();
                println!("{}", join(&values));
            }
            ("build", [tool, _, _, _, _]) => {
                let request = Request {
                    tool: *tool,
                    start: point(1),
                    finish: point(3),
                    bridge: -1,
                    connection: -1,
                    underground: false,
                    stairs: false,
                };
                show(&self.game.plan(&request)?);
                show(&self.game.build(&request)?);
            }
            ("undo", []) => println!("{}", i32::from(self.game.undo())),
            ("query", [_, _]) => println!("{}", join(&self.game.query(point(0))?)),
            ("fire", [_, _]) => println!("{}", i32::from(self.game.start_disaster(1, point(0))?)),
            ("unit", [kind, _, _]) => println!("{}", join(&self.game.send_unit(*kind as usize, point(1)))),
            ("days", [days]) => {
                self.game.set_speed(CHEETAH)?;
                let last = self.game.status()[AGE] + *days as f64;

                while self.game.status()[AGE] < last {
                    self.tick()?;
                }

                self.game.set_speed(PAUSED)?;
            }
            ("ticks", [ticks]) => {
                self.game.set_speed(CHEETAH)?;
                (0..*ticks).try_for_each(|_| self.tick())?;
                self.game.set_speed(PAUSED)?;
            }
            ("events", []) => println!("{}", join(&self.game.events.take())),
            ("show", []) => self.show()?,
            ("tile", [_, _]) => {
                let screen = self.screens.iter().flatten().next().ok_or("No view is open")?;
                let corners = picking::surface_polygon(screen.surface(), numbers[0] as i32, numbers[1] as i32);
                let corners: Vec<f64> = corners.into_iter().flat_map(|(x, y)| [x, y]).collect();
                println!("{}", join(&corners));
                let middle = ((corners[0] + corners[4]) / 2.0, (corners[1] + corners[5]) / 2.0);
                let (x, y) = picking::tile_at(screen.surface(), middle).unwrap_or((-1, -1));
                println!("{x} {y}");
            }
            ("sign", [_, _]) => {
                let (city, names) = self.game.edit_names();
                let (reason, label) = names::set_sign(city, names, point(0), text)?;
                println!("{} {label}", reason as i32);
            }
            ("name", [_, _]) => {
                let (city, names) = self.game.edit_names();
                println!("{}", i32::from(names::name_facility(city, names, point(0), text)?));
                let (label, named, text) = names::facility_name(city, names, point(0)).unwrap_or_default();
                println!("{label} {} {text}", i32::from(named));
            }
            ("team", [_, _, team]) => {
                let (city, names) = self.game.edit_names();
                println!("{}", i32::from(names::set_team(city, names, point(0), *team, text)?));

                if let Some((waits, teams)) = names::stadium(city, names, point(0)) {
                    println!("{}", i32::from(waits));
                    teams.iter().for_each(|(free, name)| println!("{} {name}", i32::from(*free)));
                }
            }
            ("reopen", []) => {
                let city = self.game.save()?;
                let state = self.game.save_state(&city);
                self.game = Game::resume(&city, &state, SEED)?.0;
                self.screens = [None, None, None];
            }
            _ => return Err("not a command".into()),
        }

        Ok(())
    }

    fn tick(&mut self) -> Result<(), String> {
        self.now += DELTA_MSEC;
        self.game.advance(DELTA_MSEC, self.now)?;

        while self.game.status()[QUESTION] != 0.0 {
            self.game.answer(false)?;
        }

        Ok(())
    }

    fn show(&self) -> Result<(), String> {
        let city = &self.game.session.city;
        println!("{}", join(&self.game.status()));
        println!("{}", join(&statistics::neighbor_cities(city)));
        println!("{}", join(&self.game.emergency()?));

        for kind in 0..data_map::MODES.len() {
            println!("{}", hash(&data_map::values(city, kind)?));
        }

        for sign in names::signs(city, &self.game.names) {
            println!("{} {} {} {}", sign.label, sign.point.x, sign.point.y, sign.text);
        }

        Ok(())
    }
}

fn run(graphics: &str, city: &str, script: &str, output: &str) -> Result<(), String> {
    let root = Path::new(graphics);
    let mut player = Player {
        game: Game::open(&files::read(Path::new(city))?, SEED)?,
        art: files::masters(root)?.into_art(),
        animations: Arc::new(files::animations(root)?),
        screens: [None, None, None],
        underground: false,
        now: 0.0,
    };
    player.game.set_speed(PAUSED)?;
    let source = String::from_utf8(files::read(Path::new(script))?).map_err(|error| error.to_string())?;

    for line in source.lines().filter(|line| !line.is_empty() && !line.starts_with('#')) {
        println!("> {line}");
        let (line, text) = line.split_once(" = ").unwrap_or((line, ""));
        let mut words = line.split(' ');
        let command = words.next().unwrap_or_default();
        let numbers: Vec<i64> = words
            .map(|word| word.parse().map_err(|error| format!("{line}: {error}")))
            .collect::<Result<_, String>>()?;
        player
            .command(command, &numbers, text)
            .map_err(|error| format!("{line}: {error}"))?;
    }

    let file = player.game.save()?;
    write(&format!("{output}.state"), &player.game.save_state(&file))?;

    write(output, &file)
}

fn show(plan: &Plan) {
    println!("{}", join(&plan.numbers()));
    println!("{}", join(&plan.rows().concat().into_iter().map(f64::from).collect::<Vec<_>>()));
}

fn join(values: &[f64]) -> String {
    values.iter().map(f64::to_string).collect::<Vec<_>>().join(" ")
}

/// FNV-1a.
fn hash(bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(0x811c_9dc5, |hash: u32, byte| (hash ^ u32::from(*byte)).wrapping_mul(0x0100_0193))
}

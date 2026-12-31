//! Edits the terrain of a new city, hides parts of the picture and lists the
//! connections natively, as the reference of
//! `docs/web-port/stage6/check_land.cjs`, which makes the same calls.
//!
//! land_city <graphics folder> <city file> <script> <output city file>
//! land_city --hide <graphics folder> <city file> <output folder> <parts>...
//! land_city --connections <city file>
//!
//! The first form runs a script and prints what each call gives. The script is
//! `docs/web-port/stage6/land.txt`. Refer to `Player::command` for its lines.
//! The second one writes `<parts>-<view>.rgba` for each sum of hidden parts, and
//! the third one prints the connections, both to compare with the Godot version.

use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_view::art::CityArt;
use sc2k_view::picking;
use sc2k_web::connections::connections;
use sc2k_web::filter::Filter;
use sc2k_web::founding::{Draft, Terrain};
use sc2k_web::game::Game;
use sc2k_web::graphics::Animations;
use sc2k_web::painter::{Painter, Use};
use sc2k_web::screen::{Screen, regions};
use sc2k_web::tools::{Plan, Request};
use sc2k_web::{files, landscape};
use std::path::Path;
use std::sync::Arc;

const SEED: i64 = 1;
const DELTA_MSEC: f64 = 200.0;
const PAUSED: i64 = 1;
const CHEETAH: i64 = 4;
const AGE: usize = 3;
const QUESTION: usize = 9;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let result = match &words[..] {
        ["--hide", graphics, city, output, parts @ ..] => hidden(graphics, city, output, parts),
        ["--connections", city] => list(city),
        [graphics, city, script, output] => run(graphics, city, script, output),
        _ => Err("usage: land_city <graphics folder> <city file> <script> <output city file>".into()),
    };

    if let Err(error) = result {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn write(path: &str, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"))
}

fn hidden(graphics: &str, city: &str, output: &str, parts: &[&str]) -> Result<(), String> {
    let art = files::masters(Path::new(graphics))?.into_art();
    let city = sc2k_web::open_city(&files::read(Path::new(city))?)?;

    for text in parts {
        let filter = Filter::from_bits(text.parse().map_err(|error| format!("{text}: {error}"))?);

        for view in 0..3 {
            let mut painter = Painter::filtered(&city, &art, view, Use::Export, filter)?;
            let height = painter.height;
            write(&format!("{output}/{text}-{view}.rgba"), &painter.rows(0, height)?)?;
        }
    }

    Ok(())
}

fn list(city: &str) -> Result<(), String> {
    for sign in connections(&sc2k_web::open_city(&files::read(Path::new(city))?)?) {
        println!("{} {} {} {}", sign.point.x, sign.point.y, sign.name, sign.digit);
    }

    Ok(())
}

struct Player {
    game: Option<Game>,
    /// The city that waits while the terrain editor is open.
    held: Option<Game>,
    draft: Option<Draft>,
    art: CityArt,
    animations: Arc<Animations>,
    screens: [Option<Screen>; 3],
    filter: Filter,
    now: f64,
}

impl Player {
    fn game(&mut self) -> Result<&mut Game, String> {
        self.game.as_mut().ok_or("No city is open".into())
    }

    fn draft(&mut self) -> Result<&mut Draft, String> {
        self.draft.as_mut().ok_or("No terrain is made".into())
    }

    fn command(&mut self, command: &str, numbers: &[i64]) -> Result<(), String> {
        let point = |at: usize| Vec2i::new(numbers[at], numbers[at + 1]);

        match (command, numbers) {
            ("terrain", [ocean, river, hills, water, trees, seed]) => {
                let terrain = Terrain {
                    ocean: *ocean != 0,
                    river: *river != 0,
                    hills: *hills,
                    water: *water,
                    trees: *trees,
                };
                let draft = Draft::new(terrain, *seed as u64)?;
                println!("{}", join(&draft.numbers()));
                self.draft = Some(draft);
            }
            ("picture", [view]) => {
                let Self { draft, art, .. } = self;
                let draft = draft.as_ref().ok_or("No terrain is made")?;
                println!("{}", hash(&draft.picture(art, *view as usize)?.0));
            }
            ("edit", []) => {
                let terrain = self.draft()?.edit()?;
                self.held = self.game.replace(terrain);
                self.screens = Default::default();
            }
            ("close", [keep]) => {
                if *keep != 0 {
                    self.keep()?;
                }

                self.game = self.held.take();
                self.screens = Default::default();
            }
            ("facts", []) => {
                let [ocean, river] = self.draft()?.waters();
                println!("{}", join(&landscape::facts(&self.game()?.session.city, ocean, river)));
            }
            ("tools", []) => println!("{}", join(&landscape::list().concat())),
            ("land", [tool, _, _, _, _, brush, round, levels, density]) => {
                let request = landscape::Request {
                    tool: *tool,
                    start: point(1),
                    finish: point(3),
                    brush: *brush,
                    round: *round != 0,
                    levels: *levels,
                    density: *density,
                };
                let game = self.game()?;

                for plan in [landscape::plan(game, &request)?, landscape::build(game, &request)?] {
                    // `plan` and `build` of engine.ts give these two after the plan
                    println!("{} {}", plan.sea_level, plan.levels);
                    show(&plan.plan);
                }
            }
            ("found", [difficulty, year]) => {
                if self.held.is_some() {
                    self.keep()?;
                }

                self.game = Some(self.draft()?.found(*difficulty, *year, "Test", "Mayor")?);
                self.held = None;
                self.draft = None;
                self.screens = Default::default();
            }
            ("hide", [parts]) => {
                self.filter = Filter::from_bits(*parts as i32);

                for screen in self.screens.iter_mut().flatten() {
                    screen.hide(self.filter);
                }
            }
            ("open", [view]) => {
                let game = self.game.as_ref().ok_or("No city is open")?;
                let mut screen = Screen::new(&game.session.city, &self.art, *view as usize, false)?;
                screen.animate(self.animations.clone());
                screen.hide(self.filter);
                screen.show(&game.session.city, &self.art, false)?;
                self.screens[*view as usize] = Some(screen);
            }
            ("under", [under]) => {
                let game = self.game.as_ref().ok_or("No city is open")?;

                for screen in self.screens.iter_mut().flatten() {
                    screen.show(&game.session.city, &self.art, *under != 0)?;
                }
            }
            ("turn", [counter_clockwise]) => {
                let game = self.game.as_mut().ok_or("No city is open")?;
                game.turn(*counter_clockwise != 0)?;

                for screen in self.screens.iter_mut().flatten() {
                    screen.turn(&game.session.city, &self.art)?;
                }
            }
            ("sync", [view]) => {
                let Self { screens, game, art, .. } = self;
                let screen = screens[*view as usize].as_mut().ok_or("The view is not open")?;
                let game = game.as_ref().ok_or("No city is open")?;
                let rects = screen.sync(&game.session.city, art, 0, true)?;
                let regions = regions(&rects, 256, (screen.width, screen.height));
                println!("{}", join(&regions.concat().into_iter().map(f64::from).collect::<Vec<_>>()));
            }
            ("paint", [view, frame]) => {
                let screen = self.screens[*view as usize].as_mut().ok_or("The view is not open")?;
                println!("{}", hash(&screen.paint(Rect::new(0, 0, screen.width, screen.height), *frame)?));
            }
            ("build", [tool, _, _, _, _]) => {
                let request = Request {
                    tool: *tool,
                    start: point(1),
                    finish: point(3),
                    bridge: -1,
                    connection: 1,
                    underground: false,
                    stairs: false,
                };
                show(&self.game()?.build(&request)?);
            }
            ("undo", []) => println!("{}", i32::from(self.game()?.undo())),
            ("query", [_, _]) => println!("{}", join(&self.game()?.query(point(0))?)),
            ("connections", []) => {
                let game = self.game.as_ref().ok_or("No city is open")?;
                let screen = self.screens.iter().flatten().next().ok_or("No view is open")?;

                for sign in connections(&game.session.city) {
                    let (x, y) = (sign.point.x, sign.point.y);
                    let corners = picking::surface_polygon(screen.surface(), x as i32, y as i32);
                    let left = corners.iter().map(|corner| corner.0 / 4.0).sum::<f64>();
                    let top = corners.iter().map(|corner| corner.1 / 4.0).sum::<f64>();
                    println!("{x} {y} {left} {top} {} {} {}", sign.side, sign.name, sign.digit);
                }
            }
            ("days", [days]) => {
                let game = self.game.as_mut().ok_or("No city is open")?;
                game.set_speed(CHEETAH)?;
                let last = game.status()[AGE] + *days as f64;

                while game.status()[AGE] < last {
                    self.now += DELTA_MSEC;
                    game.advance(DELTA_MSEC, self.now)?;

                    while game.status()[QUESTION] != 0.0 {
                        game.answer(false)?;
                    }
                }

                game.set_speed(PAUSED)?;
            }
            ("status", []) => println!("{}", join(&self.game()?.status())),
            _ => return Err("not a command".into()),
        }

        Ok(())
    }

    fn keep(&mut self) -> Result<(), String> {
        let terrain = self.game.as_mut().ok_or("No city is open")?;
        self.draft.as_mut().ok_or("No terrain is made")?.keep(terrain);

        Ok(())
    }
}

fn run(graphics: &str, city: &str, script: &str, output: &str) -> Result<(), String> {
    let root = Path::new(graphics);
    let mut player = Player {
        game: Some(Game::open(&files::read(Path::new(city))?, SEED)?),
        held: None,
        draft: None,
        art: files::masters(root)?.into_art(),
        animations: Arc::new(files::animations(root)?),
        screens: Default::default(),
        filter: Filter::default(),
        now: 0.0,
    };
    player.game()?.set_speed(PAUSED)?;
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

    let file = player.game()?.save()?;
    write(&format!("{output}.state"), &player.game()?.save_state(&file))?;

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

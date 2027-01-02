//! The C functions of the WebAssembly module. JavaScript allocates a buffer
//! with `rs_alloc`, writes into linear memory, passes the pointer, and frees the
//! buffer with `rs_free`. A function that can fail gives 0 for success and 1
//! for an error, whose text `rs_error_ptr` and `rs_error_len` give. A panic
//! traps after it stores its text there.
//!
//! The module has one thread, so its state is thread-local.

use crate::connections;
use crate::data_map;
use crate::filter::Filter;
use crate::finance::{self, Rates};
use crate::founding::{Draft, Terrain};
use crate::game::Game;
use crate::graphics::{self, Animations, Masters};
use crate::landscape;
use crate::names;
use crate::painter::{Painter, Use};
use crate::save;
use crate::screen::{self, Screen};
use crate::statistics;
use crate::tools::{self, Plan, Request};
use sc2k_render::Rect;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::new_city::city_of;
use sc2k_view::art::CityArt;
use sc2k_view::{geometry, picking};
use std::cell::RefCell;
use std::sync::Arc;

#[derive(Default)]
struct State {
    masters: Option<Masters>,
    art: Option<CityArt>,
    animations: Arc<Animations>,
    game: Option<Game>,
    /// The terrain of a new city that did not start.
    draft: Option<Draft>,
    /// The open screens by graphics size.
    screens: [Option<Screen>; 3],
    /// The graphics size that took the changes of the city last: the page shows it.
    synced: usize,
    /// The screens show the pipes, subways and tunnels instead of the ground.
    underground: bool,
    export: Option<Painter>,
    /// The terrain editor is open. `game` then is the terrain of `draft`.
    editor: Option<Editor>,
    /// What does not show on the ground.
    filter: Filter,
    /// The results that the page reads after a call.
    pixels: Vec<u8>,
    file: Vec<u8>,
    map: Vec<u8>,
    regions: Vec<[i32; 2]>,
    numbers: Vec<f64>,
    tiles: Vec<[i32; 5]>,
}

/// What waits while the terrain editor is open.
struct Editor {
    game: Option<Game>,
    underground: bool,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
    static ERROR: RefCell<String> = const { RefCell::new(String::new()) };
}

impl State {
    fn game(&mut self) -> Result<&mut Game, String> {
        self.game.as_mut().ok_or_else(|| "No city is open".into())
    }

    /// The open city, but not the terrain of the editor: it has no clock, takes
    /// no buildings, and is no city to save.
    fn city(&mut self) -> Result<&mut Game, String> {
        if self.editor.is_some() {
            return Err("The terrain editor is open".into());
        }

        self.game()
    }

    fn screen(&mut self, view: usize) -> Result<&mut Screen, String> {
        self.screens
            .get_mut(view)
            .and_then(Option::as_mut)
            .ok_or_else(|| "This graphics size is not open".into())
    }

    /// The screen whose land the player sees. The other open ones keep the land of
    /// their last `rs_view_sync`.
    fn seen(&self) -> Option<&Screen> {
        self.screens[self.synced].as_ref().or_else(|| self.screens.iter().flatten().next())
    }
}

impl State {
    /// Play another city. This closes all screens.
    fn enter(&mut self, game: Game) {
        self.game = Some(game);
        self.screens = Default::default();
        self.export = None;

        if let Some(editor) = self.editor.take() {
            self.underground = editor.underground;
        }
    }

    /// Go back to the city that was open before the terrain editor. This closes
    /// all screens.
    fn leave_editor(&mut self) {
        if let Some(editor) = self.editor.take() {
            self.game = editor.game;
            self.underground = editor.underground;
            self.screens = Default::default();
            self.export = None;
        }
    }

    fn show(&mut self, plan: &Plan) {
        self.numbers = plan.numbers();
        self.tiles = plan.rows();
    }
}

fn run(call: impl FnOnce(&mut State) -> Result<(), String>) -> i32 {
    match STATE.with_borrow_mut(call) {
        Ok(()) => 0,
        Err(error) => {
            ERROR.set(error);
            1
        }
    }
}

/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
unsafe fn input<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if len == 0 {
        return &[];
    }

    // SAFETY: the caller of the export promises the range.
    unsafe { std::slice::from_raw_parts(ptr, len) }
}

/// Store the text of each panic for `rs_error_ptr`. Call this one time, first.
#[unsafe(no_mangle)]
pub extern "C" fn rs_init() {
    std::panic::set_hook(Box::new(|info| {
        let text = info.to_string();
        ERROR.with(|error| {
            if let Ok(mut error) = error.try_borrow_mut() {
                *error = text;
            }
        });
    }));
}

/// A zeroed buffer of `len` bytes.
#[unsafe(no_mangle)]
pub extern "C" fn rs_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0_u8; len].into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` must come from `rs_alloc(len)` with the same `len`, and not be freed yet.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_free(ptr: *mut u8, len: usize) {
    // SAFETY: the caller returns the box that `rs_alloc` made.
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_error_ptr() -> *const u8 {
    ERROR.with_borrow(|error| error.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_error_len() -> usize {
    ERROR.with_borrow(String::len)
}

/// Decode the images of a graphics bundle. `rs_graphics_derive` must follow.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_graphics_decode(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let bytes = unsafe { input(ptr, len) };

    run(|state| {
        let files = crate::bundle::read(bytes)?;
        state.masters = Some(graphics::decode(|path| files.get(path).copied())?);

        Ok(())
    })
}

/// Make the small and medium sprites, and the art of the painter.
#[unsafe(no_mangle)]
pub extern "C" fn rs_graphics_derive() -> i32 {
    run(|state| {
        let masters = state.masters.take().ok_or("The graphics are not decoded")?;
        state.art = Some(masters.into_art());

        Ok(())
    })
}

/// Decode `count` animations of an animation bundle from number `first` on.
/// The number is how many it has. All graphics sizes play them from then on.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_animations_decode(ptr: *const u8, len: usize, first: usize, count: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let bytes = unsafe { input(ptr, len) };

    run(|state| {
        let files = crate::bundle::read(bytes)?;
        let mut animations = Animations::clone(&state.animations);
        let all = graphics::decode_animations(|path| files.get(path).copied(), first, count, &mut animations)?;
        state.animations = Arc::new(animations);
        state.numbers = vec![all as f64];

        for screen in state.screens.iter_mut().flatten() {
            screen.animate(state.animations.clone());
        }

        Ok(())
    })
}

/// Open the bytes of a city file. `seed` seeds the simulation random; the page
/// passes the time. The speed is the saved one. This closes all screens.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_city_open(ptr: *const u8, len: usize, seed: f64) -> i32 {
    // SAFETY: the caller promises the range.
    let bytes = unsafe { input(ptr, len) };

    run(|state| {
        let game = Game::open(bytes, seed as i64)?;
        state.enter(game);

        Ok(())
    })
}

/// Open the bytes of a city file and go on where `rs_state_save` stopped. The
/// number is 1 then, or 0 when the state is not of this file: the city is open
/// all the same, as `rs_city_open` opens it.
///
/// # Safety
/// Both pointers and lengths must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_city_resume(ptr: *const u8, len: usize, state_ptr: *const u8, state_len: usize, seed: f64) -> i32 {
    // SAFETY: the caller promises the ranges.
    let (bytes, saved) = unsafe { (input(ptr, len), input(state_ptr, state_len)) };

    run(|state| {
        let (game, restored) = Game::resume(bytes, saved, seed as i64)?;
        state.enter(game);
        state.numbers = vec![f64::from(u8::from(restored))];

        Ok(())
    })
}

/// Put what a list of saves shows about the bytes of a city file in the
/// numbers. The open city stays as it is.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_city_summary(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let bytes = unsafe { input(ptr, len) };

    run(|state| {
        state.numbers = save::summary(bytes)?;

        Ok(())
    })
}

/// Make the file of the city. `rs_file_ptr` and `rs_file_len` give it.
#[unsafe(no_mangle)]
pub extern "C" fn rs_city_save() -> i32 {
    run(|state| {
        state.file = state.city()?.save()?;

        Ok(())
    })
}

/// Make the state beside the file of the last `rs_city_save`, which must still
/// be there. `rs_file_ptr` and `rs_file_len` then give the state.
#[unsafe(no_mangle)]
pub extern "C" fn rs_state_save() -> i32 {
    run(|state| {
        let city = std::mem::take(&mut state.file);
        state.file = state.city()?.save_state(&city);

        Ok(())
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_file_ptr() -> *const u8 {
    STATE.with_borrow(|state| state.file.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_file_len() -> usize {
    STATE.with_borrow(|state| state.file.len())
}

/// Let `delta_msec` pass at the game speed. `now_msec` is `performance.now()`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_advance(delta_msec: f64, now_msec: f64) -> i32 {
    sc2k_sim::sim::clock::set_now_usec((now_msec * 1000.0) as u64);

    run(|state| state.city()?.advance(delta_msec, now_msec))
}

/// 1 pauses; 2 Turtle, 3 Llama, 4 Cheetah, 5 African Swallow.
#[unsafe(no_mangle)]
pub extern "C" fn rs_set_speed(speed: i32) -> i32 {
    run(|state| state.city()?.set_speed(i64::from(speed)))
}

/// Answer the question that stops the clock.
#[unsafe(no_mangle)]
pub extern "C" fn rs_answer(accept: i32) -> i32 {
    run(|state| state.game()?.answer(accept != 0))
}

/// Put what the question is about in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_question() -> i32 {
    run(|state| {
        state.numbers = state.game()?.question_facts().to_vec();

        Ok(())
    })
}

/// Read sixteen little-endian i32 rates, or none for the rates of the city.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
unsafe fn wanted_rates(ptr: *const u8, len: usize) -> Result<Option<Rates>, String> {
    // SAFETY: the caller promises the range.
    let (words, rest) = unsafe { input(ptr, len) }.as_chunks::<4>();

    if words.is_empty() && rest.is_empty() {
        return Ok(None);
    }

    let rates: Vec<i32> = words.iter().map(|word| i32::from_le_bytes(*word)).collect();
    let rates = Rates::try_from(rates).map_err(|_| "The budget needs sixteen rates")?;

    Ok(Some(rates))
}

/// Put the budget in the numbers, as it would be with these rates. The city
/// stays as it is.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_budget(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let wanted = unsafe { wanted_rates(ptr, len) };

    run(|state| {
        let city = &state.game()?.session.city;
        state.numbers = finance::report(city, &finance::rates(city, wanted?));

        Ok(())
    })
}

/// Put the twelve months of each budget item in the numbers.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_budget_months(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let wanted = unsafe { wanted_rates(ptr, len) };

    run(|state| {
        let city = &state.game()?.session.city;
        state.numbers = finance::months(city, &finance::rates(city, wanted?));

        Ok(())
    })
}

/// Set the rates, and whether the years pass without the question.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_budget_set(ptr: *const u8, len: usize, automatic: i32) -> i32 {
    // SAFETY: the caller promises the range.
    let wanted = unsafe { wanted_rates(ptr, len) };

    run(|state| state.game()?.set_budget(wanted?, automatic != 0))
}

/// Answer the annual budget with the rates of the new year.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_budget_answer(ptr: *const u8, len: usize, automatic: i32) -> i32 {
    // SAFETY: the caller promises the range.
    let wanted = unsafe { wanted_rates(ptr, len) };

    run(|state| state.game()?.answer_budget(wanted?, automatic != 0))
}

/// Put the ordinances in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_ordinances() -> i32 {
    run(|state| {
        state.numbers = finance::ordinance_list(&state.game()?.session.city)?;

        Ok(())
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_ordinance_set(ordinance: i32, enabled: i32) -> i32 {
    run(|state| state.game()?.set_ordinance(ordinance.into(), enabled != 0))
}

/// Put the bonds in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_bonds() -> i32 {
    run(|state| {
        state.numbers = finance::bond_list(&state.game()?.session.city)?;

        Ok(())
    })
}

/// Issue a bond with 1, or repay the oldest with 0. The number is 0, or why
/// the bank refuses.
#[unsafe(no_mangle)]
pub extern "C" fn rs_bond_change(issue: i32) -> i32 {
    run(|state| {
        state.numbers = vec![state.game()?.change_bonds(issue != 0)? as f64];

        Ok(())
    })
}

/// Put the sixteen histories in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_graphs() -> i32 {
    run(|state| {
        state.numbers = statistics::graphs(&state.game()?.session.city)?;

        Ok(())
    })
}

/// Put the residents by age in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_population() -> i32 {
    run(|state| {
        state.numbers = statistics::population(&state.game()?.session.city);

        Ok(())
    })
}

/// Put the industries in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_industries() -> i32 {
    run(|state| {
        state.numbers = statistics::industries(&state.game()?.session.city);

        Ok(())
    })
}

/// Set the extra tax of an industry, or of all with -1.
#[unsafe(no_mangle)]
pub extern "C" fn rs_industry_tax(industry: i32, rate: i32) -> i32 {
    run(|state| state.game()?.set_industry_tax(industry.into(), rate.into()))
}

/// Put the land use of the city in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_land_use() -> i32 {
    run(|state| {
        state.numbers = statistics::land_use(&state.game()?.session.city)?;

        Ok(())
    })
}

/// Put the neighbor cities in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_neighbors() -> i32 {
    run(|state| {
        state.numbers = statistics::neighbor_cities(&state.game()?.session.city);

        Ok(())
    })
}

/// Put the number of the weather in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_weather() -> i32 {
    run(|state| {
        state.numbers = vec![statistics::weather(&state.game()?.session.city)];

        Ok(())
    })
}

/// Make a data map, 0 through 17. `rs_map_ptr` and `rs_map_len` give one byte
/// for each tile, at `x * edge + y`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_map(kind: usize) -> i32 {
    run(|state| {
        state.map = data_map::values(&state.game()?.session.city, kind)?;

        Ok(())
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_map_ptr() -> *const u8 {
    STATE.with_borrow(|state| state.map.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_map_len() -> usize {
    STATE.with_borrow(|state| state.map.len())
}

/// Put the running disaster and the units in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_emergency() -> i32 {
    run(|state| {
        state.numbers = state.game()?.emergency()?;

        Ok(())
    })
}

/// Start a disaster, 1 through 18. (x, y) is the tile in the middle of the
/// page. The number is 1, or 0 when the city has no place for it.
#[unsafe(no_mangle)]
pub extern "C" fn rs_disaster_start(disaster: i32, x: i32, y: i32) -> i32 {
    run(|state| {
        let started = state.city()?.start_disaster(disaster.into(), Vec2i::new(x.into(), y.into()))?;
        state.numbers = vec![f64::from(u8::from(started))];

        Ok(())
    })
}

/// Let disasters come by themselves with 1, or not with 0.
#[unsafe(no_mangle)]
pub extern "C" fn rs_disasters_allow(allow: i32) -> i32 {
    run(|state| {
        state.game()?.allow_disasters(allow != 0);

        Ok(())
    })
}

/// Send a unit to a tile: 0 police, 1 fire, 2 military. The numbers are the
/// reason of a refusal or 0, the unit, the count of units, and the sounds.
#[unsafe(no_mangle)]
pub extern "C" fn rs_unit_send(kind: usize, x: i32, y: i32) -> i32 {
    run(|state| {
        state.numbers = state.game()?.send_unit(kind, Vec2i::new(x.into(), y.into()));

        Ok(())
    })
}

/// Take all units off the map.
#[unsafe(no_mangle)]
pub extern "C" fn rs_units_recall() -> i32 {
    run(|state| {
        state.game()?.recall_units();

        Ok(())
    })
}

/// Put what happened since the last call in the numbers, and forget it.
#[unsafe(no_mangle)]
pub extern "C" fn rs_events() -> i32 {
    run(|state| {
        state.numbers = state.game()?.events.take();

        Ok(())
    })
}

/// Make the terrain of a new city. The sliders are 0 through 47. The open city
/// stays as it is, and an earlier terrain goes. The numbers describe the terrain.
#[unsafe(no_mangle)]
pub extern "C" fn rs_new_terrain(ocean: i32, river: i32, hills: i32, water: i32, trees: i32, seed: f64) -> i32 {
    run(|state| {
        let terrain = Terrain {
            ocean: ocean != 0,
            river: river != 0,
            hills: hills.into(),
            water: water.into(),
            trees: trees.into(),
        };
        if state.editor.is_some() {
            return Err("The terrain editor is open".into());
        }

        let draft = Draft::new(terrain, seed as u64)?;
        state.numbers = draft.numbers();
        state.draft = Some(draft);

        Ok(())
    })
}

/// Paint the whole terrain of `rs_new_terrain` in graphics size `view`. The
/// numbers give the width and height, and `rs_pixels_ptr` the RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_new_picture(view: usize) -> i32 {
    run(|state| {
        state.pixels = Vec::new();
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        let draft = state.draft.as_ref().ok_or("No terrain is made")?;
        let (pixels, width, height) = draft.picture(art, view)?;
        state.pixels = pixels;
        state.numbers = vec![width.into(), height.into()];

        Ok(())
    })
}

/// Start a city on the terrain of `rs_new_terrain`, and play it. The names are
/// UTF-8; the city keeps their ASCII characters.
///
/// # Safety
/// Both pointers and lengths must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_new_found(
    difficulty: i32,
    year: i32,
    name_ptr: *const u8,
    name_len: usize,
    mayor_ptr: *const u8,
    mayor_len: usize,
) -> i32 {
    // SAFETY: the caller promises the ranges.
    let names = unsafe { [input(name_ptr, name_len), input(mayor_ptr, mayor_len)] };
    let [name, mayor] = names.map(String::from_utf8_lossy);

    run(|state| {
        let draft = state.draft.as_mut().ok_or("No terrain is made")?;

        // the editor stays open when the city cannot start
        if state.editor.is_some()
            && let Some(terrain) = &mut state.game
        {
            draft.keep(terrain);
        }

        let game = draft.found(difficulty.into(), year.into(), &name, &mayor)?;
        state.enter(game);
        state.draft = None;

        Ok(())
    })
}

/// Forget the terrain of `rs_new_terrain`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_new_cancel() {
    STATE.with_borrow_mut(|state| {
        state.leave_editor();
        state.draft = None;
    });
}

/// Put the status of the city in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_status() -> i32 {
    run(|state| {
        state.numbers = state.game()?.status().to_vec();

        Ok(())
    })
}

/// Put the x and y of the densest place of the city in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_city_center() -> i32 {
    run(|state| {
        state.numbers = state.game()?.center().map(f64::from).to_vec();

        Ok(())
    })
}

/// The tools: `TOOL_VALUES` numbers for each, in `rs_numbers_ptr`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tools() -> i32 {
    run(|state| {
        state.numbers = tools::list(&state.game()?.session).concat();

        Ok(())
    })
}

fn request(tool: i32, from: [i32; 2], to: [i32; 2], answers: [i32; 2], choices: [i32; 2]) -> Request {
    let point = |[x, y]: [i32; 2]| Vec2i::new(x.into(), y.into());

    Request {
        tool: tool.into(),
        start: point(from),
        finish: point(to),
        bridge: answers[0].into(),
        connection: answers[1].into(),
        underground: choices[0] != 0,
        stairs: choices[1] != 0,
    }
}

/// What a tool would do from tile (x0, y0) to (x1, y1); a tool for one place
/// reads (x1, y1). `bridge` and `connection` answer the questions of an earlier
/// plan, or are -1. A line turns one time and reaches (x1, y1), or it is
/// refused; with `stairs` it takes the steps of the original route and may stop
/// early. The city stays as it is. `rs_numbers_ptr` gives the plan and
/// `rs_tiles_ptr` its tiles.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn rs_plan(
    tool: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    bridge: i32,
    connection: i32,
    underground: i32,
    stairs: i32,
) -> i32 {
    let request = request(tool, [x0, y0], [x1, y1], [bridge, connection], [underground, stairs]);

    run(|state| {
        let plan = state.city()?.plan(&request)?;
        state.show(&plan);

        Ok(())
    })
}

/// Make the edit of `rs_plan` with the same arguments, and give the same results.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn rs_build(
    tool: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    bridge: i32,
    connection: i32,
    underground: i32,
    stairs: i32,
) -> i32 {
    let request = request(tool, [x0, y0], [x1, y1], [bridge, connection], [underground, stairs]);

    run(|state| {
        let plan = state.city()?.build(&request)?;
        state.show(&plan);

        Ok(())
    })
}

/// The x, y, mark, reason and value of each tile of the last plan or edit.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tiles_ptr() -> *const i32 {
    STATE.with_borrow(|state| state.tiles.as_ptr().cast())
}

/// The count of tiles.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tiles_len() -> usize {
    STATE.with_borrow(|state| state.tiles.len())
}

/// Put the corners of the surface of each tile of the last plan or edit in the
/// numbers, as `rs_tile_corners` gives them for one tile.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tiles_corners() -> i32 {
    run(|state| {
        let screen = state.seen().ok_or("No graphics size is open")?;
        state.numbers = state
            .tiles
            .iter()
            .flat_map(|[x, y, ..]| picking::surface_polygon(screen.surface(), *x, *y))
            .flat_map(|(x, y)| [x, y])
            .collect();

        Ok(())
    })
}

/// The picture of a sprite of the large size, 1000 through 1499. The numbers
/// give its width and height, and `rs_pixels_ptr` its RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_sprite(id: i32) -> i32 {
    run(|state| {
        let hd = state.art.as_ref().and_then(|art| art.hd.as_ref()).ok_or("No graphics are loaded")?;
        let sprite = hd.sprites.get(&i64::from(id)).ok_or_else(|| format!("No sprite {id}"))?;
        state.numbers = vec![f64::from(sprite.image.width), f64::from(sprite.image.height)];
        state.pixels = sprite.image.pixels.clone();

        Ok(())
    })
}

/// 1 when `rs_undo` can take the last edit back.
#[unsafe(no_mangle)]
pub extern "C" fn rs_can_undo() -> i32 {
    STATE.with_borrow(|state| i32::from(state.game.as_ref().is_some_and(Game::can_undo)))
}

/// Take the last edit back. Gives 1 when it did.
#[unsafe(no_mangle)]
pub extern "C" fn rs_undo() -> i32 {
    STATE.with_borrow_mut(|state| i32::from(state.game.as_mut().is_some_and(Game::undo)))
}

/// What a query of a tile shows, in `rs_numbers_ptr`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_query(x: i32, y: i32) -> i32 {
    run(|state| {
        state.numbers = state.game()?.query(Vec2i::new(x.into(), y.into()))?;

        Ok(())
    })
}

/// Put the signs of the city in the numbers: for each its label, its tile, the
/// middle of the surface of the tile in the large view, and its text.
#[unsafe(no_mangle)]
pub extern "C" fn rs_signs() -> i32 {
    run(|state| {
        let game = state.game.as_ref().ok_or("No city is open")?;
        let screen = state.seen().ok_or("No graphics size is open")?;
        let mut numbers = Vec::new();

        for sign in names::signs(&game.session.city, &game.names) {
            let corners = picking::surface_polygon(screen.surface(), sign.point.x as i32, sign.point.y as i32);
            let middle = corners
                .iter()
                .fold((0.0, 0.0), |sum, corner| (sum.0 + corner.0 / 4.0, sum.1 + corner.1 / 4.0));
            numbers.extend([sign.label, sign.point.x, sign.point.y].map(|value| value as f64));
            numbers.extend([middle.0, middle.1]);
            numbers.extend(names::codes(&sign.text));
        }

        state.numbers = numbers;

        Ok(())
    })
}

/// The reason why no sign can stand on a tile, or 0; the label of the sign that
/// stands there, or 0; and its text.
#[unsafe(no_mangle)]
pub extern "C" fn rs_sign(x: i32, y: i32) -> i32 {
    run(|state| {
        let game = state.game()?;
        let (city, point) = (&game.session.city, Vec2i::new(x.into(), y.into()));
        let (reason, label) = names::sign_site(city, point);
        let text = if label == 0 { String::new() } else { game.names.text(city, label) };
        state.numbers = vec![f64::from(reason as i32), label as f64];
        state.numbers.extend(names::codes(&text));

        Ok(())
    })
}

/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
unsafe fn input_text<'a>(ptr: *const u8, len: usize) -> std::borrow::Cow<'a, str> {
    // SAFETY: the caller promises the range.
    String::from_utf8_lossy(unsafe { input(ptr, len) })
}

/// Place a sign, change its UTF-8 text, or take it away with an empty text. The
/// numbers are the reason of a refusal or 0, and the label.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_sign_set(x: i32, y: i32, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let text = unsafe { input_text(ptr, len) };

    run(|state| {
        let (city, names) = state.game()?.edit_names();
        let (reason, label) = names::set_sign(city, names, Vec2i::new(x.into(), y.into()), &text)?;
        state.numbers = vec![f64::from(reason as i32), label as f64];

        Ok(())
    })
}

/// The label of the facility on a tile, or 0 without one; 1 when the player
/// named it; and its name.
#[unsafe(no_mangle)]
pub extern "C" fn rs_name(x: i32, y: i32) -> i32 {
    run(|state| {
        let game = state.game()?;
        let found = names::facility_name(&game.session.city, &game.names, Vec2i::new(x.into(), y.into()));
        let (label, named, text) = found.unwrap_or_default();
        state.numbers = vec![label as f64, f64::from(u8::from(named))];
        state.numbers.extend(names::codes(&text));

        Ok(())
    })
}

/// Name the facility on a tile. An empty text gives it its first name again.
/// The number is 1, or 0 without a facility.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_name_set(x: i32, y: i32, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let text = unsafe { input_text(ptr, len) };

    run(|state| {
        let (city, names) = state.game()?.edit_names();
        let named = names::name_facility(city, names, Vec2i::new(x.into(), y.into()), &text)?;
        state.numbers = vec![f64::from(u8::from(named))];

        Ok(())
    })
}

/// The stadium on a tile: 1 when it waits for its team, then for each of the
/// five games 1 when it is free, and the saved name of the team. No numbers
/// without a stadium.
#[unsafe(no_mangle)]
pub extern "C" fn rs_stadium(x: i32, y: i32) -> i32 {
    run(|state| {
        let game = state.game()?;
        let mut numbers = Vec::new();

        if let Some((waits, teams)) = names::stadium(&game.session.city, &game.names, Vec2i::new(x.into(), y.into())) {
            numbers.push(f64::from(u8::from(waits)));

            for (free, name) in teams {
                numbers.push(f64::from(u8::from(free)));
                numbers.extend(names::codes(&name));
            }
        }

        state.numbers = numbers;

        Ok(())
    })
}

/// Give the stadium on a tile a team of the game `team`, 0 through 4. The
/// number is 1, or 0 when it cannot be.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_stadium_team(x: i32, y: i32, team: i32, ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let name = unsafe { input_text(ptr, len) };

    run(|state| {
        let (city, names) = state.game()?.edit_names();
        let given = names::set_team(city, names, Vec2i::new(x.into(), y.into()), team.into(), &name)?;
        state.numbers = vec![f64::from(u8::from(given))];

        Ok(())
    })
}

/// The f64 values of the last `rs_status`, `rs_city_center` or `rs_tile_corners`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_numbers_ptr() -> *const f64 {
    STATE.with_borrow(|state| state.numbers.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_numbers_len() -> usize {
    STATE.with_borrow(|state| state.numbers.len())
}

/// The pixel size of the whole city in graphics size `view` (0, 1 or 2), or 0.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_width(view: usize) -> i32 {
    view_size(view).0
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_view_height(view: usize) -> i32 {
    view_size(view).1
}

fn view_size(view: usize) -> (i32, i32) {
    STATE.with_borrow(|state| match &state.game {
        Some(game) if view < 3 => geometry::view_size(view, game.session.city.map_size as i32),
        _ => (0, 0),
    })
}

/// Turn the map a quarter turn: counterclockwise with 1, or clockwise with 0.
/// The open graphics sizes show it; the page paints everything again.
#[unsafe(no_mangle)]
pub extern "C" fn rs_turn(counter_clockwise: i32) -> i32 {
    run(|state| {
        state.game()?.turn(counter_clockwise != 0)?;

        for screen in state.screens.iter_mut().flatten() {
            let game = state.game.as_ref().ok_or("No city is open")?;
            let art = state.art.as_ref().ok_or("No graphics are loaded")?;
            screen.turn(&game.session.city, art)?;
        }

        Ok(())
    })
}

/// Prepare to paint the city as it is now in graphics size `view`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_open(view: usize) -> i32 {
    run(|state| {
        let game = state.game.as_ref().ok_or("No city is open")?;
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        let mut screen = Screen::new(&game.session.city, art, view, state.underground)?;
        screen.animate(state.animations.clone());

        if !state.filter.shows_all() {
            screen.hide(state.filter);
            screen.show(&game.session.city, art, state.underground)?;
        }

        state.screens[view] = Some(screen);

        Ok(())
    })
}

/// Free the memory of a graphics size.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_close(view: usize) {
    STATE.with_borrow_mut(|state| {
        if let Some(screen) = state.screens.get_mut(view) {
            *screen = None;
        }
    });
}

/// Show the pipes, subways and tunnels with 1, or the ground with 0, in every
/// open graphics size and in those that open later. It takes the changes of the
/// city too. The page paints everything again.
#[unsafe(no_mangle)]
pub extern "C" fn rs_underground(underground: i32) -> i32 {
    run(|state| {
        if state.editor.is_some() {
            return Err("The terrain editor is open".into());
        }

        state.underground = underground != 0;

        for screen in state.screens.iter_mut().flatten() {
            let game = state.game.as_ref().ok_or("No city is open")?;
            let art = state.art.as_ref().ok_or("No graphics are loaded")?;
            screen.show(&game.session.city, art, state.underground)?;
        }

        Ok(())
    })
}

/// Take the changes of the city into an open graphics size. `rs_regions_ptr`
/// then gives the regions of `region` by `region` pixels to paint again.
/// `phase` counts tenths of a second and animates fires and other disasters.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_sync(view: usize, region: i32, phase: f64, vehicles: i32) -> i32 {
    run(|state| {
        if region < 1 {
            return Err("The region size must be positive".into());
        }

        let game = state.game.as_ref().ok_or("No city is open")?;
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        let screen = state
            .screens
            .get_mut(view)
            .and_then(Option::as_mut)
            .ok_or("This graphics size is not open")?;
        let rects = screen.sync(&game.session.city, art, phase as i64, vehicles != 0)?;
        state.synced = view;
        state.regions = screen::regions(&rects, region, (screen.width, screen.height));

        Ok(())
    })
}

/// Show the dust, smoke and launches as they are at `now_msec` in an open
/// graphics size. Those that happened since the last call start now, in every
/// open size. `now_msec` is any clock that does not run backward.
/// `rs_regions_ptr` gives the regions to paint again, as after `rs_view_sync`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_effects(view: usize, region: i32, now_msec: f64) -> i32 {
    run(|state| {
        if region < 1 {
            return Err("The region size must be positive".into());
        }

        let started = state.game()?.events.take_effects();

        if !started.is_empty() {
            let art = state.art.as_ref().ok_or("No graphics are loaded")?;

            for screen in state.screens.iter_mut().flatten() {
                screen.start_effects(&started, art, now_msec);
            }
        }

        // the page asks in every frame, also in the moment between two cities
        let Some(screen) = state.screens.get_mut(view).and_then(Option::as_mut) else {
            state.regions.clear();
            return Ok(());
        };
        let rects = screen.play_effects(now_msec)?;
        let size = (screen.width, screen.height);
        state.regions = screen::regions(&rects, region, size);

        Ok(())
    })
}

/// The columns and rows of the last `rs_view_sync`: two i32 values for each region.
#[unsafe(no_mangle)]
pub extern "C" fn rs_regions_ptr() -> *const i32 {
    STATE.with_borrow(|state| state.regions.as_ptr().cast())
}

/// The number of regions.
#[unsafe(no_mangle)]
pub extern "C" fn rs_regions_len() -> usize {
    STATE.with_borrow(|state| state.regions.len())
}

/// Where the picture of an open graphics size changes from frame to frame
/// inside a rectangle: x, y, width and height of at most one rectangle for each
/// region of `region` by `region` pixels, in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_animated(view: usize, region: i32, x: i32, y: i32, width: i32, height: i32) -> i32 {
    run(|state| {
        if region < 1 {
            return Err("The region size must be positive".into());
        }

        state.numbers = state
            .screen(view)?
            .animated(Rect::new(x, y, width, height), region)
            .iter()
            .flat_map(|rect| [rect.x, rect.y, rect.w, rect.h])
            .map(f64::from)
            .collect();

        Ok(())
    })
}

/// Paint a rectangle of an open graphics size, with frame `frame` of the
/// animations. `rs_pixels_ptr` gives the RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_paint(view: usize, x: i32, y: i32, width: i32, height: i32, frame: i32) -> i32 {
    run(|state| {
        // free the previous pixels first, so two pictures are never in memory
        state.pixels = Vec::new();
        state.pixels = state.screen(view)?.paint(Rect::new(x, y, width, height), frame.into())?;

        Ok(())
    })
}

/// The pixels of the last paint, until the next call into the module.
#[unsafe(no_mangle)]
pub extern "C" fn rs_pixels_ptr() -> *const u8 {
    STATE.with_borrow(|state| state.pixels.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_pixels_len() -> usize {
    STATE.with_borrow(|state| state.pixels.len())
}

/// The tile under a point of the large view: `x * edge + y`, or -1. A graphics
/// size must be open.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tile_at(x: f64, y: f64) -> i32 {
    STATE
        .with_borrow(|state| {
            let screen = state.seen()?;
            let (tile_x, tile_y) = picking::tile_at(screen.surface(), (x, y))?;

            Some(tile_x * screen.surface().edge + tile_y)
        })
        .unwrap_or(-1)
}

/// Put the corners of the surface of a tile in the numbers: x and y in the
/// large view of the top, right, bottom and left corner.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tile_corners(x: i32, y: i32) -> i32 {
    run(|state| {
        let screen = state.seen().ok_or("No graphics size is open")?;
        let edge = screen.surface().edge;

        if !(0..edge).contains(&x) || !(0..edge).contains(&y) {
            return Err("The tile is outside the map".into());
        }

        state.numbers = picking::surface_polygon(screen.surface(), x, y)
            .iter()
            .flat_map(|(x, y)| [*x, *y])
            .collect();

        Ok(())
    })
}

/// Prepare the image export of the city file, as Godot paints it. Only the
/// comparison with the Godot image needs this.
#[unsafe(no_mangle)]
pub extern "C" fn rs_export_open(view: usize) -> i32 {
    run(|state| {
        let game = state.game.as_ref().ok_or("No city is open")?;
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        state.export = Some(Painter::new(&city_of(&game.session.document), art, view, Use::Export)?);

        Ok(())
    })
}

/// Paint `rows` full rows of the export from row `top`. `rs_pixels_ptr` gives
/// the RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_export_rows(top: i32, rows: i32) -> i32 {
    run(|state| {
        let export = state.export.as_mut().ok_or("No export is open")?;
        state.pixels = Vec::new();
        state.pixels = export.rows(top, rows)?;

        Ok(())
    })
}

/// Open the terrain of `rs_new_terrain` in the terrain editor. The open city
/// waits, and all screens close. The functions of the map then read the terrain.
#[unsafe(no_mangle)]
pub extern "C" fn rs_land_open() -> i32 {
    run(|state| {
        if state.editor.is_some() {
            return Err("The terrain editor is open".into());
        }

        let terrain = state.draft.as_ref().ok_or("No terrain is made")?.edit()?;
        let editor = Editor {
            game: state.game.take(),
            underground: std::mem::take(&mut state.underground),
        };
        state.enter(terrain);
        state.editor = Some(editor);

        Ok(())
    })
}

/// Close the terrain editor, and go back to the city that was open. With `keep`
/// 1 the terrain of `rs_new_terrain` gets the edits; with 0 they are lost.
#[unsafe(no_mangle)]
pub extern "C" fn rs_land_close(keep: i32) -> i32 {
    run(|state| {
        if state.editor.is_none() {
            return Err("The terrain editor is not open".into());
        }

        if keep != 0
            && let (Some(draft), Some(terrain)) = (&mut state.draft, &mut state.game)
        {
            draft.keep(terrain);
        }

        state.leave_editor();

        Ok(())
    })
}

/// Put the numbers of `rs_new_terrain` for the terrain as it is now, with the
/// edits, in the numbers.
#[unsafe(no_mangle)]
pub extern "C" fn rs_land_facts() -> i32 {
    run(|state| {
        let draft = state.draft.as_ref().ok_or("No terrain is made")?;
        state.numbers = match (&state.editor, &state.game) {
            (Some(_), Some(terrain)) => {
                let [ocean, river] = draft.waters();

                landscape::facts(&terrain.session.city, ocean, river)
            }
            _ => draft.numbers(),
        };

        Ok(())
    })
}

/// The tools of the terrain editor: `landscape::TOOL_VALUES` numbers for each.
#[unsafe(no_mangle)]
pub extern "C" fn rs_land_tools() -> i32 {
    run(|state| {
        state.numbers = landscape::list().concat();

        Ok(())
    })
}

/// What a tool of the terrain editor would do, or with `build` 1 do it.
/// `landscape::Request` explains the arguments. The numbers are the sea level,
/// the levels of a stretch, and those of `rs_plan`; `rs_tiles_ptr` gives the tiles.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn rs_land_edit(
    build: i32,
    tool: i32,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    brush: i32,
    round: i32,
    levels: i32,
    density: i32,
) -> i32 {
    let request = landscape::Request {
        tool: tool.into(),
        start: Vec2i::new(x0.into(), y0.into()),
        finish: Vec2i::new(x1.into(), y1.into()),
        brush: brush.into(),
        round: round != 0,
        levels: levels.into(),
        density: density.into(),
    };

    run(|state| {
        if state.editor.is_none() {
            return Err("The terrain editor is not open".into());
        }

        let terrain = state.game()?;
        let plan = if build != 0 {
            landscape::build(terrain, &request)?
        } else {
            landscape::plan(terrain, &request)?
        };
        state.numbers = plan.numbers();
        state.tiles = plan.plan.rows();

        Ok(())
    })
}

/// Hide parts of the ground in every graphics size: the sum of 1 buildings, 2
/// networks, 4 water, 8 trees and 16 zoned buildings, which show their zone.
/// The next `rs_view_sync` of an open size gives the regions that change.
#[unsafe(no_mangle)]
pub extern "C" fn rs_hide(parts: i32) {
    STATE.with_borrow_mut(|state| {
        state.filter = Filter::from_bits(parts);

        for screen in state.screens.iter_mut().flatten() {
            screen.hide(state.filter);
        }
    });
}

/// Put the signs at the connections to the neighbor cities in the numbers: for
/// each its tile, the middle of the surface of the tile in the large view, the
/// map side, the number of the name, and the digit after it.
#[unsafe(no_mangle)]
pub extern "C" fn rs_connections() -> i32 {
    run(|state| {
        let game = state.game.as_ref().ok_or("No city is open")?;
        let screen = state.seen().ok_or("No graphics size is open")?;
        let mut numbers = Vec::new();

        for sign in connections::connections(&game.session.city) {
            let corners = picking::surface_polygon(screen.surface(), sign.point.x as i32, sign.point.y as i32);
            let middle = corners
                .iter()
                .fold((0.0, 0.0), |sum, corner| (sum.0 + corner.0 / 4.0, sum.1 + corner.1 / 4.0));
            numbers.extend([sign.point.x, sign.point.y].map(|value| value as f64));
            numbers.extend([middle.0, middle.1]);
            numbers.extend([sign.side, sign.name, sign.digit].map(|value| value as f64));
        }

        state.numbers = numbers;

        Ok(())
    })
}

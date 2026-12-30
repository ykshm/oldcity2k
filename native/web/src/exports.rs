//! The C functions of the WebAssembly module. JavaScript allocates a buffer
//! with `rs_alloc`, writes into linear memory, passes the pointer, and frees the
//! buffer with `rs_free`. A function that can fail gives 0 for success and 1
//! for an error, whose text `rs_error_ptr` and `rs_error_len` give. A panic
//! traps after it stores its text there.
//!
//! The module has one thread, so its state is thread-local.

use crate::game::Game;
use crate::graphics::{self, Masters};
use crate::painter::Painter;
use crate::screen::{self, Screen};
use sc2k_render::Rect;
use sc2k_sim::sim::new_city::city_of;
use sc2k_view::art::CityArt;
use sc2k_view::{geometry, picking};
use std::cell::RefCell;

#[derive(Default)]
struct State {
    masters: Option<Masters>,
    art: Option<CityArt>,
    game: Option<Game>,
    /// The open screens by graphics size.
    screens: [Option<Screen>; 3],
    export: Option<Painter>,
    /// The results that the page reads after a call.
    pixels: Vec<u8>,
    file: Vec<u8>,
    regions: Vec<[i32; 2]>,
    numbers: Vec<f64>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
    static ERROR: RefCell<String> = const { RefCell::new(String::new()) };
}

impl State {
    fn game(&mut self) -> Result<&mut Game, String> {
        self.game.as_mut().ok_or_else(|| "No city is open".into())
    }

    fn screen(&mut self, view: usize) -> Result<&mut Screen, String> {
        self.screens
            .get_mut(view)
            .and_then(Option::as_mut)
            .ok_or_else(|| "This graphics size is not open".into())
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
        state.game = Some(Game::open(bytes, seed as i64)?);
        state.screens = Default::default();
        state.export = None;

        Ok(())
    })
}

/// Make the file of the city. `rs_file_ptr` and `rs_file_len` give it.
#[unsafe(no_mangle)]
pub extern "C" fn rs_city_save() -> i32 {
    run(|state| {
        state.file = state.game()?.save()?;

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

    run(|state| state.game()?.advance(delta_msec, now_msec))
}

/// 1 pauses; 2 Turtle, 3 Llama, 4 Cheetah, 5 African Swallow.
#[unsafe(no_mangle)]
pub extern "C" fn rs_set_speed(speed: i32) -> i32 {
    run(|state| state.game()?.set_speed(i64::from(speed)))
}

/// Answer the question that stops the clock.
#[unsafe(no_mangle)]
pub extern "C" fn rs_answer(accept: i32) -> i32 {
    run(|state| state.game()?.answer(accept != 0))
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

/// Prepare to paint the city as it is now in graphics size `view`.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_open(view: usize) -> i32 {
    run(|state| {
        let game = state.game.as_ref().ok_or("No city is open")?;
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        let screen = Screen::new(&game.session.city, art, view)?;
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
        state.regions = screen::regions(&rects, region, (screen.width, screen.height));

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

/// Paint a rectangle of an open graphics size. `rs_pixels_ptr` gives the RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_view_paint(view: usize, x: i32, y: i32, width: i32, height: i32) -> i32 {
    run(|state| {
        // free the previous pixels first, so two pictures are never in memory
        state.pixels = Vec::new();
        state.pixels = state.screen(view)?.paint(Rect::new(x, y, width, height))?;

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
            let screen = state.screens.iter().flatten().next()?;
            let (tile_x, tile_y) = picking::tile_at(screen.maps(), (x, y))?;

            Some(tile_x * screen.maps().edge + tile_y)
        })
        .unwrap_or(-1)
}

/// Put the corners of the surface of a tile in the numbers: x and y in the
/// large view of the top, right, bottom and left corner.
#[unsafe(no_mangle)]
pub extern "C" fn rs_tile_corners(x: i32, y: i32) -> i32 {
    run(|state| {
        let screen = state.screens.iter().flatten().next().ok_or("No graphics size is open")?;
        let edge = screen.maps().edge;

        if !(0..edge).contains(&x) || !(0..edge).contains(&y) {
            return Err("The tile is outside the map".into());
        }

        state.numbers = picking::surface_polygon(screen.maps(), x, y)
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
        state.export = Some(Painter::new(&city_of(&game.session.document), art, view)?);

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

//! The C functions of the WebAssembly module. JavaScript allocates a buffer
//! with `rs_alloc`, writes into linear memory, passes the pointer, and frees the
//! buffer with `rs_free`. A function that can fail gives 0 for success and 1
//! for an error, whose text `rs_error_ptr` and `rs_error_len` give. A panic
//! traps after it stores its text there.
//!
//! The module has one thread, so its state is thread-local.

use crate::graphics::{self, Masters};
use crate::painter::Painter;
use sc2k_sim::sim::city::City;
use sc2k_view::art::CityArt;
use std::cell::RefCell;

#[derive(Default)]
struct State {
    masters: Option<Masters>,
    art: Option<CityArt>,
    city: Option<City>,
    painter: Option<Painter>,
    pixels: Vec<u8>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
    static ERROR: RefCell<String> = const { RefCell::new(String::new()) };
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

/// Load the bytes of a city file.
///
/// # Safety
/// `ptr` and `len` must name initialized bytes in linear memory.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn rs_city_open(ptr: *const u8, len: usize) -> i32 {
    // SAFETY: the caller promises the range.
    let bytes = unsafe { input(ptr, len) };

    run(|state| {
        state.city = Some(crate::open_city(bytes)?);
        state.painter = None;

        Ok(())
    })
}

/// Prepare a painter of the loaded city in graphics size `view` (0, 1 or 2).
#[unsafe(no_mangle)]
pub extern "C" fn rs_painter_open(view: usize) -> i32 {
    run(|state| {
        let city = state.city.as_ref().ok_or("No city is loaded")?;
        let art = state.art.as_ref().ok_or("No graphics are loaded")?;
        state.painter = Some(Painter::new(city, art, view)?);

        Ok(())
    })
}

/// The pixel width of the whole picture, or 0 without a painter.
#[unsafe(no_mangle)]
pub extern "C" fn rs_painter_width() -> i32 {
    STATE.with_borrow(|state| state.painter.as_ref().map_or(0, |painter| painter.width))
}

/// The pixel height of the whole picture, or 0 without a painter.
#[unsafe(no_mangle)]
pub extern "C" fn rs_painter_height() -> i32 {
    STATE.with_borrow(|state| state.painter.as_ref().map_or(0, |painter| painter.height))
}

/// Paint `rows` full rows from row `top`. `rs_pixels_ptr` gives the RGBA pixels.
#[unsafe(no_mangle)]
pub extern "C" fn rs_painter_rows(top: i32, rows: i32) -> i32 {
    run(|state| {
        let painter = state.painter.as_mut().ok_or("No painter is open")?;
        // free the previous rows first, so two bands are never in memory
        state.pixels = Vec::new();
        state.pixels = painter.rows(top, rows)?;

        Ok(())
    })
}

/// The pixels of the last `rs_painter_rows`, until the next call into the module.
#[unsafe(no_mangle)]
pub extern "C" fn rs_pixels_ptr() -> *const u8 {
    STATE.with_borrow(|state| state.pixels.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rs_pixels_len() -> usize {
    STATE.with_borrow(|state| state.pixels.len())
}

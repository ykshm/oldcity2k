//! The WebAssembly side of the web version. It uses the core crates without
//! changes and reads only bytes in memory: `graphics` loads a standalone
//! (RGBA) graphics pack, `painter` paints the city in full color, `bundle`
//! reads the packed files of the web build, and `exports` holds the C functions
//! that TypeScript calls.

pub mod bundle;
pub mod graphics;
pub mod painter;

#[cfg(target_arch = "wasm32")]
mod exports;

/// The simulation city of the bytes of a city file.
pub fn open_city(bytes: &[u8]) -> Result<sc2k_sim::sim::city::City, String> {
    let document = sc2k_sim::formats::document::Document::parse(bytes)?;

    Ok(sc2k_sim::sim::new_city::city_of(&document))
}

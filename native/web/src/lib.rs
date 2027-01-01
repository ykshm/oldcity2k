//! The WebAssembly side of the web version. It reads only bytes in memory:
//! `graphics` loads a standalone (RGBA) graphics pack, `screen` paints the city
//! for the page and finds what changed, `compositor` makes its pixels and plays
//! the animations, `game` runs the simulation, `painter`
//! holds the painter settings and the image export, `tools` plans and makes the
//! edits of the player, `query` describes a tile, `finance`, `statistics` and
//! `data_map` hold what the windows of the city show, `emergency` starts
//! disasters and sends units, `names` keeps the texts of the player, `events` keeps what happened for the page, `save`
//! reads and resumes saved cities, `filter` hides parts of the picture,
//! `connections` finds the signs at the map edge, `landscape` edits the terrain
//! of a new city, `founding` makes new ones, `bundle` reads the packed files of the web build, and `exports` holds
//! the C functions that TypeScript calls.

use sc2k_sim::sim::city::Fixes;

pub mod bundle;
pub mod compositor;
pub mod connections;
pub mod data_map;
pub mod emergency;
pub mod events;
#[cfg(not(target_arch = "wasm32"))]
pub mod files;
pub mod filter;
pub mod finance;
pub mod founding;
pub mod game;
pub mod graphics;
pub mod ground;
pub mod landscape;
pub mod names;
pub mod painter;
pub mod query;
pub mod save;
pub mod screen;
pub mod statistics;
pub mod tools;

#[cfg(target_arch = "wasm32")]
mod exports;

/// The defects of the simulation that only the web version repairs. Refer to
/// docs/web-port/fixes-core.md.
pub const FIXES: Fixes = Fixes {
    protest_keeps_tree: true,
    nuisance_reach_from_site: true,
    free_idle_underground: true,
    launch_pays_each_arcology: true,
};

/// The simulation city of the bytes of a city file.
pub fn open_city(bytes: &[u8]) -> Result<sc2k_sim::sim::city::City, String> {
    let document = sc2k_sim::formats::document::Document::parse(bytes)?;

    Ok(sc2k_sim::sim::new_city::city_of(&document))
}

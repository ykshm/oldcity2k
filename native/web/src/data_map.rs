//! The data maps of the map window: one byte for each tile, in the order
//! `x * edge + y`. `sc2k_render::minimap` picks the original color of a tile;
//! this gives what the color means, so that the page can choose its own.
//! `docs/web-port/stage4.md` lists the values.

use sc2k_render::minimap::{MinimapCity, Mode};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::grid;
use sc2k_sim::sim::ids::sc2zone_layout as zone;
use sc2k_view::snapshot::painter_city;

use crate::painter::ALL_ALTITUDES;

/// The modes in the order of the numbers of the page.
pub const MODES: [Mode; 18] = [
    Mode::Structures,
    Mode::Zones,
    Mode::Roads,
    Mode::Rail,
    Mode::Traffic,
    Mode::Power,
    Mode::Water,
    Mode::Density,
    Mode::Growth,
    Mode::Crime,
    Mode::PolicePower,
    Mode::PoliceStations,
    Mode::Pollution,
    Mode::LandValue,
    Mode::FirePower,
    Mode::FireStations,
    Mode::Schools,
    Mode::Colleges,
];
const ALTITUDE: i32 = 0x1f;

// the palette indices of the map window
const WATER: u8 = 0x62;
const RUBBLE: u8 = 0x35;
const TREES: u8 = 0x43;
const BUILT: u8 = 0;
const MARKED: u8 = 0xff;
const SUPPLIED: u8 = 0x32;
const CONNECTED: u8 = 0x1d;
/// The color before the first of 15 levels.
const LEVELS: u8 = 0x9b;
const LAST_LEVEL: u8 = LEVELS + 15;

// the growth values between these keep the size of the city
const STEADY_FIRST: u8 = 0x7d;
const STEADY_END: u8 = 0x83;

/// Land of altitude 0 in the map of the structures.
pub const LAND: u8 = 16;
/// A road or a rail without traffic.
pub const QUIET_ROAD: u8 = 16;

pub fn values(city: &City, kind: usize) -> Result<Vec<u8>, String> {
    let mode = *MODES.get(kind).ok_or("There is no such map")?;
    let maps = painter_city(city, ALL_ALTITUDES);
    let data = mode.chunk().and_then(|id| city.chunk(id)).map_or(&[][..], |chunk| &chunk.data);
    let edge = city.map_size as usize;
    let map = MinimapCity {
        edge,
        buildings: &maps.buildings,
        zones: &maps.zones,
        flags: &maps.flags,
        underground: &maps.underground,
        altitude: &maps.altitude,
        data,
    };
    map.validate()?;

    Ok((0..edge * edge)
        .map(|tile| {
            let (x, y) = (tile / edge, tile % edge);

            match mode {
                Mode::Zones => maps.zones[tile] & zone::TYPE_MASK as u8,
                // a growing tile has the color of trees
                Mode::Growth => match grid::index(data, city.map_size, x as i64, y as i64) {
                    ..0 => 0,
                    at => growth(data[at as usize]),
                },
                _ => meaning(mode, map.color_index(x, y, mode), (maps.altitude[tile] & ALTITUDE) as u8),
            }
        })
        .collect())
}

fn growth(value: u8) -> u8 {
    match value {
        ..STEADY_FIRST => 1,
        STEADY_END.. => 2,
        _ => 0,
    }
}

fn meaning(mode: Mode, color: u8, altitude: u8) -> u8 {
    match (mode, color) {
        (Mode::Structures, WATER) => 1,
        (Mode::Structures, RUBBLE) => 2,
        (Mode::Structures, TREES) => 3,
        (Mode::Structures, BUILT) => 4,
        (Mode::Structures, _) => LAND + altitude,
        (Mode::Power | Mode::Water, CONNECTED) => 1,
        (Mode::Power | Mode::Water, SUPPLIED) => 2,
        (Mode::Power | Mode::Water, MARKED) => 3,
        (Mode::Traffic, MARKED) => QUIET_ROAD,
        (_, MARKED) => 1,
        (_, LEVELS..=LAST_LEVEL) => color - LEVELS,
        _ => 0,
    }
}

//! What a query of a tile shows, as numbers. The rules are in
//! `sc2k_sim::sim::tools::query`; `docs/web-port/stage3.md` lists the values.

use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::tools::query::{self, strings};

pub const QUERY_VALUES: usize = 26;

/// The numbers of `Engine.query` in `web/src/engine.ts`: `QUERY_VALUES` fixed
/// ones, then the sounds.
pub fn inspect(city: &City, point: Vec2i) -> Result<Vec<f64>, String> {
    let info = query::inspect(city, point)?;
    let building = city.building_id(point.x, point.y);
    let title = query::tile_name(city, point, building);
    // what an empty tile is: 0 a building, 1 land, 2 fresh water, 3 salt water, 4 the sailboat
    let ground = if building != tiles::EMPTY {
        0
    } else {
        [strings::CLEAR_TERRAIN, strings::FRESH_WATER, strings::SALT_WATER, strings::SAILBOAT]
            .iter()
            .position(|name| *name == title)
            .map_or(0, |at| at as i64 + 1)
    };
    let facility = info.microsim.filter(|_| info.kind == "specific");
    let stats = facility.unwrap_or_default();
    let mut values = vec![
        i64::from(facility.is_some()),
        building,
        ground,
        city.zone_id(point.x, point.y),
        i64::from(info.shows_traffic),
        info.traffic,
        info.altitude_feet,
        i64::from(info.altitude_is_depth),
        i64::from(info.shows_land_value),
        info.land_value,
        info.crime,
        level(&info.crime_level),
        info.pollution,
        level(&info.pollution_level),
        i64::from(info.shows_utilities),
        i64::from(city.is_powered(point.x, point.y)),
        i64::from(city.is_watered(point.x, point.y)),
        gallons(&info.water_detail),
        info.microsim_type,
        stats.tile_id,
        stats.stat_0,
        stats.stat_1,
        stats.stat_2,
        stats.stat_3,
        info.underground_id,
        info.things.first().map_or(0, |thing| thing.fields[0]),
    ];
    values.extend(info.sound_events);

    Ok(values.into_iter().map(|value| value as f64).collect())
}

/// None, Low, Medium, High and Very High: 0 to 4.
fn level(name: &str) -> i64 {
    ["None", "Low", "Medium", "High", "Very High"]
        .iter()
        .position(|known| *known == name)
        .unwrap_or(0) as i64
}

/// The number in the water line of a pump or a tower, or -1 without a line.
fn gallons(detail: &str) -> i64 {
    detail.split(' ').find_map(|word| word.parse().ok()).unwrap_or(-1)
}

//! What the player hides on the surface, as `CityViewFilter` of the Godot
//! version: buildings, networks, water or trees, and the zones view, which
//! draws each zoned building as its zone. The painter gets changed maps; the
//! city stays as it is. The underground view shows everything.

use sc2k_render::City as PainterCity;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2altitude_layout::{LEVEL_MASK, WATER_SHIFT};
use sc2k_sim::sim::ids::sc2tile_flags::WATER;
use sc2k_sim::sim::ids::sc2zone_layout::TYPE_MASK;
use sc2k_sim::sim::ids::terrain_tile_ids::{DEEP_WATER_FLAT, SHAPE_MASK, UNUSED_0E};

/// The lot in place of a hidden building, by its zone: 300 residential, 301
/// commercial, 302 industrial, 303 no zone, 304 military and ports.
const HIDDEN_BUILDING_LOTS: [i32; 16] = [303, 300, 300, 301, 301, 302, 302, 304, 304, 304, 304, 304, 304, 304, 304, 304];
/// The ground sprite of zone 0. The zones follow it.
const ZONE_SPRITES: i32 = 290;
/// The last terrain value of the waters.
const WATER_RANGE_LAST: i64 = 0x4f;
/// No replacement of a ground sprite or of the altitude of an object.
const NONE: i32 = -1;

/// What does not show. The bits are those of `HIDE` in `web/src/engine.ts`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Filter {
    pub buildings: bool,
    /// Roads, highways, rails, power lines and their bridges and tunnels.
    pub networks: bool,
    pub water: bool,
    pub trees: bool,
    /// The zones view: a zoned building shows its zone.
    pub zoned_buildings: bool,
}

impl Filter {
    pub fn from_bits(bits: i32) -> Self {
        let has = |bit: i32| bits & 1 << bit != 0;

        Self {
            buildings: has(0),
            networks: has(1),
            water: has(2),
            trees: has(3),
            zoned_buildings: has(4),
        }
    }

    pub fn shows_all(self) -> bool {
        self == Self::default()
    }

    /// The maps that the painter gets in place of `maps`.
    pub fn of(self, maps: &PainterCity) -> PainterCity {
        let mut shown = maps.clone();

        if !self.shows_all() {
            shown.ground = vec![NONE; maps.altitude.len()];
            shown.objects = vec![NONE; maps.altitude.len()];
            self.update(maps, &mut shown, 0..maps.altitude.len());
        }

        shown
    }

    /// Bring `cells` of `shown`, which `of` made, up to date with `maps`.
    pub fn update(self, maps: &PainterCity, shown: &mut PainterCity, cells: impl IntoIterator<Item = usize>) {
        for cell in cells {
            let (building, zone) = (i64::from(maps.buildings[cell]), i64::from(maps.zones[cell]) & TYPE_MASK);
            let flags = i64::from(maps.flags[cell]);
            let terrain = i64::from(maps.terrain[cell]);
            let developed = building >= tiles::DEVELOPED_FIRST;

            shown.altitude[cell] = maps.altitude[cell];
            shown.zones[cell] = maps.zones[cell];
            shown.underground[cell] = maps.underground[cell];

            shown.ground[cell] = if developed && self.zoned_buildings && zone > 0 {
                ZONE_SPRITES + zone as i32
            } else if developed && self.buildings {
                HIDDEN_BUILDING_LOTS[zone as usize]
            } else {
                NONE
            };
            let hidden = shown.ground[cell] != NONE
                || self.networks && (tiles::POWER_LINE_FIRST..=tiles::RAIL_SUBWAY_LAST).contains(&building)
                || self.trees && (tiles::TREE_FIRST..=tiles::TREE_LAST).contains(&building);
            shown.buildings[cell] = if hidden { tiles::EMPTY as u8 } else { maps.buildings[cell] };

            // a bridge stays at the height of the water that it crosses
            shown.objects[cell] = if self.water && flags & WATER != 0 {
                maps.altitude[cell] >> WATER_SHIFT & LEVEL_MASK as i32
            } else {
                NONE
            };
            (shown.flags[cell], shown.terrain[cell]) = if self.water {
                let bed = if (DEEP_WATER_FLAT..=WATER_RANGE_LAST).contains(&terrain) {
                    (terrain & SHAPE_MASK).min(UNUSED_0E)
                } else {
                    terrain
                };

                ((flags & !WATER) as u8, bed as u8)
            } else {
                (maps.flags[cell], maps.terrain[cell])
            };
        }

        shown.traffic.clone_from(&maps.traffic);
        shown.dispatch.clone_from(&maps.dispatch);
    }
}

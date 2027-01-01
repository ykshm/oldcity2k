//! What the tools of the city and those of the terrain editor share, where an edit
//! of the web version differs from one run of the command.
//! `docs/web-port/fixes-web.md` tells why.

use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2tile_flags::{SALT_WATER, WATER};
use std::collections::BTreeSet;

/// The most runs of the level command in one edit. A run moves each tile that is
/// not even one level or more, and the heights are 0 to 31.
pub const MOST_RUNS: usize = 32;

/// How many levels the tiles are away from the target, all together.
pub fn uneven(city: &City, tiles: &[Vec2i], target: i64) -> i64 {
    tiles.iter().map(|tile| (city.land_altitude(tile.x, tile.y) - target).abs()).sum()
}

/// Make the water of an edit fresh where no salt water is near. `before` has the
/// flags before the edit. Land near the sea, and land that was sea, keeps the salt
/// flag, which means nothing until the tile gets water. The salt water reaches as
/// far as a pump and a desalination plant look: the 3 by 3 tiles. Gives whether a
/// flag changed.
pub fn freshen(city: &mut City, before: &[u8]) -> bool {
    let edge = city.map_size;
    let flags = &city.xbit.data;
    let is_salt = |index: usize| i64::from(flags[index]) & (SALT_WATER | WATER) == SALT_WATER | WATER;
    let near = |index: usize| {
        let (x, y) = (index as i64 / edge, index as i64 % edge);

        ((x - 1).max(0)..(x + 2).min(edge)).flat_map(move |x| ((y - 1).max(0)..(y + 2).min(edge)).map(move |y| (x * edge + y) as usize))
    };
    let mut alone: BTreeSet<usize> = (0..flags.len())
        .filter(|index| i64::from(before[*index]) & WATER == 0 && is_salt(*index))
        .collect();
    let mut reached: Vec<usize> = alone
        .iter()
        .copied()
        .filter(|index| near(*index).any(|other| is_salt(other) && !alone.contains(&other)))
        .collect();

    // the new tiles that touch the sea stay salt, and so do the new ones next to them
    while let Some(index) = reached.pop() {
        if alone.remove(&index) {
            reached.extend(near(index).filter(|other| alone.contains(other)));
        }
    }

    if alone.is_empty() {
        return false;
    }

    let flags = city.xbit.mutate();

    for index in alone {
        flags[index] &= !(SALT_WATER as u8);
    }

    true
}

//! The signs at the connections to the neighbor cities, as `CityNeighbors` of
//! the Godot version. No record holds them: a sign stands at each connection
//! marker, with the name of the neighbor behind that map edge and a digit.

use sc2k_sim::sim::city::City;
use sc2k_sim::sim::civic::neighbors::{STRIDE, slot_of_side};
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::sc2overlay_layout::CONNECTION_MARKER;
use sc2k_sim::sim::overlay;

/// A marker nearer than this many tiles to an edge belongs to that edge.
const EDGE_REACH: i64 = 2;
const FIRST_DIGIT: i64 = 5;
const DIGITS: i64 = 5;
// the map sides, as `statistics::neighbor_cities` numbers them
const HIGH_X: i64 = 0;
const HIGH_Y: i64 = 1;
const LOW_X: i64 = 2;
const LOW_Y: i64 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Connection {
    pub point: Vec2i,
    /// The map side: 0 high x, 1 high y, 2 low x, 3 low y.
    pub side: i64,
    /// The number of the name of the neighbor, or 0 for the ocean.
    pub name: i64,
    /// The number after the name, 5 to 9.
    pub digit: i64,
}

/// The connections, in painter order.
pub fn connections(city: &City) -> Vec<Connection> {
    let edge = city.map_size;
    let mut found = Vec::new();
    let mut index = overlay::find(&city.xtxt.data, CONNECTION_MARKER, 0);

    while index >= 0 {
        let point = Vec2i::new(index / edge, index % edge);
        let (side, along) = side_of(point, edge);
        let slot = slot_of_side(side, city.compass_rotation());
        found.push(Connection {
            point,
            side,
            name: city.misc_u32(misc::NEIGHBORS + slot * STRIDE) & 0xffff,
            digit: FIRST_DIGIT + along % DIGITS,
        });
        index = overlay::find(&city.xtxt.data, CONNECTION_MARKER, index + 1);
    }

    found.sort_by_key(|connection| (connection.point.x + connection.point.y, connection.point.y));

    found
}

/// The side of a marker, and its place along it. At a corner the last of these
/// rules wins, in the order of the original.
fn side_of(Vec2i { x, y }: Vec2i, edge: i64) -> (i64, i64) {
    let mut result = (HIGH_X, 0);

    if y < EDGE_REACH {
        result = (LOW_Y, x);
    }

    if x >= edge - EDGE_REACH {
        result = (HIGH_X, y);
    }

    if y >= edge - EDGE_REACH {
        result = (HIGH_Y, edge - 1 - x);
    }

    if x < EDGE_REACH {
        result = (LOW_X, edge - 1 - y);
    }

    result
}

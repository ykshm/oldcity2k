//! The terrain editor of a new city: the tools of the Godot version, each with
//! a plan and an edit like those of `tools`. An edit costs nothing. The city of
//! `Draft::edit` is not founded yet. `docs/web-port/stage6-rust.md` lists the
//! tools and the numbers.

use crate::game::Game;
use crate::ground;
use crate::tools::{Mark, Plan, Question, Reason, Shape, State, Tile, line};
use sc2k_game::edits::Undo;
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::ids::terrain_tile_ids as terrain;
use sc2k_sim::sim::random::SimRandom;
use sc2k_sim::sim::tools::catalog::MAX_SLOTS_PER_GROUP;
use sc2k_sim::sim::tools::commands::landscape::terrain::{SUBTOOL_LEVEL, SUBTOOL_LOWER, SUBTOOL_RAISE, TerrainPath};
use sc2k_sim::sim::tools::commands::landscape::{self, editor};
use sc2k_sim::sim::tools::commands::{EditBase, ToolArgs};
use sc2k_sim::sim::tools::ids::group;
use sc2k_sim::sim::tools::ids::landscape::{FOREST, STREAM, TREES, WATER};
use sc2k_sim::sim::tools::sounds;
use std::collections::HashSet;

// the tools: group * 12 + subtool, as in `tools`
pub const LEVEL: i64 = SUBTOOL_LEVEL;
pub const RAISE: i64 = SUBTOOL_RAISE;
pub const LOWER: i64 = SUBTOOL_LOWER;
pub const STRETCH: i64 = 5;
pub const RAISE_SEA: i64 = 6;
pub const LOWER_SEA: i64 = 7;
pub const PLACE_TREES: i64 = group::LANDSCAPE * MAX_SLOTS_PER_GROUP + TREES;
pub const PLACE_WATER: i64 = group::LANDSCAPE * MAX_SLOTS_PER_GROUP + WATER;
pub const PLACE_STREAM: i64 = group::LANDSCAPE * MAX_SLOTS_PER_GROUP + STREAM;
pub const PLACE_FOREST: i64 = group::LANDSCAPE * MAX_SLOTS_PER_GROUP + FOREST;

/// The shape of a tool for the whole map, after those of `Shape`.
const WHOLE_MAP: i64 = 3;
/// The widest brush, and the brush of the level tool, of the Godot editor.
pub const WIDEST_BRUSH: i64 = 15;
const LEVEL_BRUSH: i64 = 5;
/// A stretch moves the ground at most this many levels.
pub const MOST_LEVELS: i64 = 31;

struct Tool {
    tool: i64,
    shape: i64,
    /// The first width of its brush, or 0 when it has none.
    brush: i64,
}

const fn tool(tool: i64, shape: i64, brush: i64) -> Tool {
    Tool { tool, shape, brush }
}

/// The tools in the order of the Godot editor.
const TOOLS: [Tool; 10] = [
    tool(RAISE, Shape::Area as i64, 0),
    tool(LOWER, Shape::Area as i64, 0),
    tool(STRETCH, Shape::Point as i64, 0),
    tool(LEVEL, Shape::Area as i64, LEVEL_BRUSH),
    tool(RAISE_SEA, WHOLE_MAP, 0),
    tool(LOWER_SEA, WHOLE_MAP, 0),
    tool(PLACE_WATER, Shape::Area as i64, 1),
    tool(PLACE_STREAM, Shape::Point as i64, 0),
    tool(PLACE_TREES, Shape::Area as i64, 1),
    tool(PLACE_FOREST, Shape::Area as i64, 1),
];
pub const TOOL_VALUES: usize = 6;

/// Each tool: number, shape, first and widest brush, the most levels of a
/// stretch or 0, and 1 when it reads the density.
pub fn list() -> Vec<[f64; TOOL_VALUES]> {
    TOOLS
        .iter()
        .map(|known| {
            [
                known.tool,
                known.shape,
                known.brush,
                if known.brush > 0 { WIDEST_BRUSH } else { 0 },
                if known.tool == STRETCH { MOST_LEVELS } else { 0 },
                i64::from(known.tool == PLACE_FOREST),
            ]
            .map(|value| value as f64)
        })
        .collect()
}

/// An edit of the terrain. A tool reads only the fields that `list` gives it;
/// one for a point reads `finish`.
#[derive(Clone, Copy, Debug)]
pub struct Request {
    pub tool: i64,
    pub start: Vec2i,
    pub finish: Vec2i,
    /// 0 for the rectangle from `start` to `finish`, or the width of a brush
    /// that goes from one to the other.
    pub brush: i64,
    pub round: bool,
    /// How far a stretch moves the ground: up, or down when negative.
    pub levels: i64,
    /// How dense a forest gets, in percent: 50 to 150.
    pub density: i64,
}

/// A plan, and what only the editor shows.
#[derive(Clone, Debug)]
pub struct LandPlan {
    pub plan: Plan,
    /// The sea level after the edit.
    pub sea_level: i64,
    /// How far the stretch moves the ground. It stops at the least and greatest height.
    pub levels: i64,
}

impl LandPlan {
    /// The two numbers of the editor, then those of `Plan`.
    pub fn numbers(&self) -> Vec<f64> {
        let mut values = vec![self.sea_level as f64, self.levels as f64];
        values.extend(self.plan.numbers());

        values
    }
}

impl Request {
    fn group(&self) -> i64 {
        self.tool / MAX_SLOTS_PER_GROUP
    }

    fn arguments(&self) -> ToolArgs {
        ToolArgs {
            group: self.group(),
            subtool: self.tool % MAX_SLOTS_PER_GROUP,
            cost: 0,
            free_mode: true,
        }
    }

    /// The tiles that the player selects, each one time and inside the map.
    fn selected(&self, shape: i64, edge: i64) -> Vec<Vec2i> {
        let (a, b) = (self.start, self.finish);

        if shape == WHOLE_MAP {
            return Vec::new();
        }

        if shape == Shape::Point as i64 {
            return vec![b];
        }

        if self.brush == 0 {
            return (a.x.min(b.x)..=a.x.max(b.x))
                .flat_map(|x| (a.y.min(b.y)..=a.y.max(b.y)).map(move |y| Vec2i::new(x, y)))
                .collect();
        }

        let brush = brush(self.brush, self.round);
        let mut seen = HashSet::new();

        line(a, b)
            .into_iter()
            .flat_map(|center| brush.iter().map(move |offset| center + *offset))
            .filter(|point| (0..edge).contains(&point.x) && (0..edge).contains(&point.y) && seen.insert(point.x * edge + point.y))
            .collect()
    }
}

/// The tiles of a brush around its center, as `brush_tiles` of the Godot map.
fn brush(width: i64, round: bool) -> Vec<Vec2i> {
    let width = width.clamp(1, WIDEST_BRUSH);
    let offset = (width - 1) / 2;
    // twice the distance from the middle, to stay in whole numbers
    let far = |at: i64| (2 * at - (width - 1)).pow(2);

    (0..width)
        .flat_map(|x| (0..width).map(move |y| (x, y)))
        .filter(|(x, y)| !round || far(*x) + far(*y) <= width * width)
        .map(|(x, y)| Vec2i::new(x - offset, y - offset))
        .collect()
}

/// Run the command of a request. Gives its sounds, or `None` when nothing changes.
fn change(city: &mut City, random: &mut SimRandom, request: &Request, selected: &[Vec2i]) -> Option<Vec<i64>> {
    let arguments = request.arguments();
    let result: EditBase = match request.tool {
        LEVEL => return level(city, random, &arguments, request.start, selected),
        RAISE | LOWER => {
            let path = TerrainPath {
                start: request.start,
                points: selected,
                target_override: -1,
            };

            landscape::terrain::apply(city, &arguments, &path, Some(random)).base
        }
        PLACE_TREES | PLACE_WATER | PLACE_FOREST => {
            let before = city.xbit.data.clone();
            let result = landscape::apply(city, &arguments, selected, random, Some(request.density)).base;

            if request.tool == PLACE_WATER && result.ok {
                ground::freshen(city, &before);
            }

            result
        }
        _ => {
            let point = selected.first().copied().unwrap_or(Vec2i::ZERO);

            editor::apply(city, arguments.group, arguments.subtool, point, random, request.levels).base
        }
    };

    result.ok.then(|| heard(&arguments, result.sound_events))
}

/// Run the level command until the tiles are even, or until it brings them no closer.
fn level(city: &mut City, random: &mut SimRandom, arguments: &ToolArgs, start: Vec2i, selected: &[Vec2i]) -> Option<Vec<i64>> {
    let target = city.land_altitude(start.x, start.y);
    let path = TerrainPath {
        start,
        points: selected,
        target_override: target,
    };
    let mut left = ground::uneven(city, selected, target);
    let mut sounds = None;

    for _ in 0..ground::MOST_RUNS {
        let result = landscape::terrain::apply(city, arguments, &path, Some(random)).base;

        if !result.ok {
            break;
        }

        sounds.get_or_insert_with(Vec::new).extend(result.sound_events);
        let last = std::mem::replace(&mut left, ground::uneven(city, selected, target));

        if left == 0 || left >= last {
            break;
        }
    }

    sounds.map(|sounds| heard(arguments, sounds))
}

/// The sounds of an edit, each one time. `heard` are those of the command.
fn heard(arguments: &ToolArgs, mut heard: Vec<i64>) -> Vec<i64> {
    if arguments.group == group::BULLDOZER {
        heard.push(sounds::TRACTOR);
    } else {
        heard.extend(sounds::success_events(arguments.group, arguments.subtool));
    }

    let mut seen = HashSet::new();
    heard.retain(|sound| seen.insert(*sound));

    heard
}

/// What the request would do. The terrain stays as it is.
pub fn plan(game: &Game, request: &Request) -> Result<LandPlan, String> {
    let known = TOOLS
        .iter()
        .find(|known| known.tool == request.tool)
        .ok_or("The terrain editor does not have this tool")?;

    if !(0..=if known.brush > 0 { WIDEST_BRUSH } else { 0 }).contains(&request.brush) {
        return Err("The tool does not have this brush".into());
    }

    let city = &game.session.city;
    let edge = city.map_size;
    let inside = |point: Vec2i| (0..edge).contains(&point.x) && (0..edge).contains(&point.y);
    let mut plan = LandPlan {
        plan: Plan {
            state: State::Refused,
            reason: Reason::Outside,
            question: Question::None,
            notice: Reason::None,
            cost: 0,
            funds: city.funds(),
            residents: 0,
            span: 0,
            options: Vec::new(),
            sounds: Vec::new(),
            tiles: Vec::new(),
        },
        sea_level: city.misc_u32(misc::WATER_LEVEL),
        levels: 0,
    };

    if known.shape != WHOLE_MAP && !inside(request.finish) || known.shape == Shape::Area as i64 && !inside(request.start) {
        return Ok(plan);
    }

    let selected = request.selected(known.shape, edge);
    let mut after = city.clone();
    let mut random = SimRandom::new(game.session.randoms.random.state);
    let sounds = change(&mut after, &mut random, request, &selected);
    plan.plan.tiles = compare(city, &after, request, &selected, sounds.is_some());

    if let Some(sounds) = sounds {
        plan.plan.state = State::Ready;
        plan.plan.reason = Reason::None;
        plan.plan.sounds = sounds;
        plan.sea_level = after.misc_u32(misc::WATER_LEVEL);

        if request.tool == STRETCH {
            let height = |city: &City| city.land_altitude(request.finish.x, request.finish.y);
            plan.levels = height(&after) - height(city);
        }
    } else {
        // a tile knows more than "nothing would change"
        plan.plan.reason = match request.tool {
            RAISE_SEA | LOWER_SEA => Reason::HeightLimit,
            _ => plan
                .plan
                .tiles
                .iter()
                .map(|tile| tile.reason)
                .find(|reason| *reason != Reason::NoChange)
                .unwrap_or(Reason::NoChange),
        };
    }

    Ok(plan)
}

/// The selected tiles, and the others that the edit changes. A new slope alone
/// is not a change. A forest and a stream choose their tiles by chance, so what
/// they leave out is no refusal once the edit is `made`.
fn compare(before: &City, after: &City, request: &Request, selected: &[Vec2i], made: bool) -> Vec<Tile> {
    let edge = before.map_size;
    let height = |city: &City, point: Vec2i| city.land_altitude(point.x, point.y);
    let water = |city: &City, point: Vec2i| city.is_water(point.x, point.y);
    let building = |city: &City, point: Vec2i| city.building_id(point.x, point.y);
    let heights = [RAISE, LOWER, LEVEL, STRETCH].contains(&request.tool);
    let trees = [PLACE_TREES, PLACE_FOREST].contains(&request.tool);
    let value = |point: Vec2i| {
        if heights {
            height(after, point)
        } else if trees {
            building(after, point)
        } else {
            i64::from(water(after, point))
        }
    };
    let changed = |point: Vec2i| {
        height(before, point) != height(after, point)
            || water(before, point) != water(after, point)
            || building(before, point) != building(after, point)
    };
    let placed = |point: Vec2i| {
        if heights {
            height(before, point) != height(after, point)
        } else {
            changed(point)
        }
    };
    let by_chance = made && [PLACE_FOREST, PLACE_STREAM].contains(&request.tool);
    let mut rows: Vec<Tile> = selected
        .iter()
        .filter(|point| !by_chance || placed(**point))
        .map(|point| {
            let placed = placed(*point);

            Tile {
                point: *point,
                mark: if placed { Mark::Placed } else { Mark::Refused },
                reason: if placed { Reason::None } else { refusal(before, request, *point) },
                value: value(*point),
            }
        })
        .collect();

    let known: HashSet<i64> = selected.iter().map(|point| point.x * edge + point.y).collect();
    // these tools choose their tiles themselves
    let mark = if [RAISE_SEA, LOWER_SEA, PLACE_STREAM].contains(&request.tool) {
        Mark::Placed
    } else {
        Mark::Affected
    };
    rows.extend(
        (0..edge * edge)
            .filter(|index| !known.contains(index))
            .map(|index| Vec2i::new(index / edge, index % edge))
            .filter(|point| changed(*point))
            .map(|point| Tile {
                point,
                mark,
                reason: Reason::None,
                value: value(point),
            }),
    );

    rows
}

/// Why a tool leaves a selected tile as it is.
fn refusal(city: &City, request: &Request, point: Vec2i) -> Reason {
    let (x, y) = (point.x, point.y);
    let water = city.is_water(x, y) || [terrain::WATERFALL, terrain::FORBIDDEN_COAST].contains(&city.terrain_id(x, y));

    match request.tool {
        RAISE | LOWER => Reason::HeightLimit,
        LEVEL if city.land_altitude(x, y) != city.land_altitude(request.start.x, request.start.y) => Reason::HeightLimit,
        STRETCH if request.levels != 0 => Reason::HeightLimit,
        PLACE_TREES | PLACE_FOREST if water => Reason::Water,
        _ => Reason::NoChange,
    }
}

/// Make the edit of the request. A request whose plan is not ready changes nothing.
pub fn build(game: &mut Game, request: &Request) -> Result<LandPlan, String> {
    let plan = plan(game, request)?;

    if plan.plan.state != State::Ready {
        return Ok(plan);
    }

    let session = &mut game.session;
    let known = TOOLS.iter().find(|known| known.tool == request.tool).ok_or("No tool")?;
    let selected = request.selected(known.shape, session.city.map_size);
    let before = Undo::capture(session);
    change(&mut session.city, &mut session.randoms.random, request, &selected);
    session.undo = before.finish(session, "terrain");
    session.revision += 1;
    session.map_revision += 1;
    game.edited();

    Ok(plan)
}

/// The numbers of `Draft::numbers` for the terrain as it is now, where `ocean`
/// and `river` are those that the generator made.
pub fn facts(city: &City, ocean: bool, river: bool) -> Vec<f64> {
    let count = |known: &dyn Fn(i64, i64) -> bool| {
        (0..city.map_size)
            .flat_map(|x| (0..city.map_size).map(move |y| (x, y)))
            .filter(|(x, y)| known(*x, *y))
            .count() as i64
    };
    let heights = || (0..city.map_size).flat_map(|x| (0..city.map_size).map(move |y| city.land_altitude(x, y)));

    [
        count(&|x, y| city.is_water(x, y)),
        count(&|x, y| (tiles::TREE_FIRST..=tiles::TREE_LAST).contains(&city.building_id(x, y))),
        heights().min().unwrap_or(0),
        heights().max().unwrap_or(0),
        i64::from(ocean),
        i64::from(river),
        city.misc_u32(misc::WATER_LEVEL),
    ]
    .map(|value| value as f64)
    .to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_brush_has_the_tiles_of_the_godot_map() {
        assert_eq!(brush(1, true), [Vec2i::ZERO]);
        assert_eq!(brush(2, true).len(), 4);
        assert_eq!(brush(3, true).len(), 9);
        assert_eq!(brush(5, true).len(), 21);
        assert_eq!(brush(5, false).len(), 25);
        // an even brush has its center left of and above its middle
        assert_eq!(brush(4, false)[0], Vec2i::new(-1, -1));
        assert_eq!(brush(15, false)[0], Vec2i::new(-7, -7));
    }
}

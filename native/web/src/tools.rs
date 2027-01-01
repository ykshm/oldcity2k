//! The city tools for the page: the list of tools, the plan of an edit before
//! it is made, and the edit. The commands are in `sc2k_game::edits` and
//! `sc2k_sim::sim::tools`. A plan runs the command and puts the city back, so
//! the plan and the edit agree. Every value is a number; `docs/web-port/stage3.md`
//! lists them.

use crate::ground;
use sc2k_game::edits::{self, Outcome, Selection, UNSELECTED, Undo};
use sc2k_game::session::Session;
use sc2k_game::values::{boolean, int, ints, items, set, text};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2overlay_layout::CONNECTION_MARKER;
use sc2k_sim::sim::ids::sc2tile_flags::WATER;
use sc2k_sim::sim::ids::sc2zone_layout as zone;
use sc2k_sim::sim::ids::terrain_tile_ids as terrain;
use sc2k_sim::sim::ids::underground_tile_ids as under;
use sc2k_sim::sim::tools::catalog::{self, MAX_SLOTS_PER_GROUP};
use sc2k_sim::sim::tools::commands::building::{self, facilities};
use sc2k_sim::sim::tools::commands::network::bridge::BRIDGE_CANCELLED;
use sc2k_sim::sim::tools::commands::{DIRECTIONS, scaled};
use sc2k_sim::sim::tools::highway::{self, FLAT_TERRAIN_SHAPE, SECTION_OFFSETS, snap_anchor};
use sc2k_sim::sim::tools::ids::group;
use sc2k_sim::sim::tools::network::{MODE_ROAD, TERRAIN_IS_NETWORK_SLOPE};
use sc2k_sim::sim::tools::sounds;
use sc2k_sim::sim::value::Value;
use sc2k_sim::sim::{landmarks, overlay};
use std::collections::HashSet;

/// How the player selects tiles: one place, a line, or a rectangle.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Point = 0,
    Line = 1,
    Area = 2,
}

/// The tools of the original game, without the emergency dispatch, the signs,
/// and the tools of the terrain editor. The metropolis rewards and the
/// landmarks are not original.
const TOOLS: [(Shape, i64, &[i64]); 18] = [
    (Shape::Area, group::BULLDOZER, &[0, 1, 2, 3, 4]),
    (Shape::Area, group::LANDSCAPE, &[0, 1]),
    (Shape::Line, group::POWER, &[0]),
    (Shape::Point, group::POWER, &[2, 3, 4, 5, 6, 7, 8, 9, 10]),
    (Shape::Line, group::WATER, &[0]),
    (Shape::Point, group::WATER, &[1, 2, 3, 4]),
    (Shape::Point, group::REWARDS, &[0, 1, 2, 3, 5, 6, 7, 8]),
    (Shape::Line, group::ROADS, &[0, HIGHWAY]),
    (Shape::Point, group::ROADS, &[TUNNEL, 3, 4]),
    (Shape::Line, group::RAIL, &[0, 1]),
    (Shape::Point, group::RAIL, &[2, 3, 4]),
    (Shape::Area, group::PORTS, &[0, 1]),
    (Shape::Area, group::RESIDENTIAL, &[0, 1]),
    (Shape::Area, group::COMMERCIAL, &[0, 1]),
    (Shape::Area, group::INDUSTRIAL, &[0, 1]),
    (Shape::Point, group::EDUCATION, &[0, 1, 2, 3]),
    (Shape::Point, group::SERVICES, &[0, 1, 2, 3]),
    (Shape::Point, group::RECREATION, &[0, 1, 2, 3, 4]),
];
const HIGHWAY: i64 = 1;
const TUNNEL: i64 = 2;
const DEMOLISH: i64 = 0;
const LEVEL: i64 = 1;
const DEZONE: i64 = 4;
const PLACE_WATER: i64 = 1;

/// The buildings that residents can refuse, and how near they must live, as
/// the building command has them.
const NUISANCES: [i64; 6] = [
    tiles::GAS_POWER,
    tiles::OIL_POWER,
    tiles::NUCLEAR_POWER,
    tiles::COAL_POWER,
    tiles::PRISON,
    tiles::WATER_TREATMENT,
];
const NUISANCE_REACH: i64 = 8;
/// One residential tile refuses with a chance of 1 in this.
const NUISANCE_ODDS: i64 = 200;

/// Enough for any edit, to see the tiles of one that the city cannot pay.
const AMPLE_FUNDS: i64 = 0x7000_0000;
pub const TOOL_VALUES: usize = 8;
pub const PLAN_VALUES: usize = 12;

/// Why a tile or an edit is refused, or what an edit leaves out.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Reason {
    None = 0,
    Funds = 1,
    Outside = 2,
    Slope = 3,
    Water = 4,
    Occupied = 5,
    Military = 6,
    /// The city does not have this tool yet.
    Unavailable = 7,
    Waste = 8,
    /// A connection to a neighbor city or a label holds the tile.
    Protected = 9,
    /// The tile is already so, or it holds nothing to change.
    NoChange = 10,
    /// The route cannot start or cannot go on here.
    RouteBlocked = 11,
    /// The shore or the water does not allow a bridge.
    BridgeSite = 12,
    /// The chosen bridge type does not fit this water.
    BridgeType = 13,
    /// The route does not leave the map here.
    ConnectionSite = 14,
    /// An on-ramp needs a highway and a road at right angles.
    RampSite = 15,
    Waterfall = 16,
    /// The connection needs a rail or a subway next to it.
    RailSite = 17,
    /// A marina needs land and water.
    Shore = 18,
    /// The residents refused it.
    Residents = 19,
    /// The city holds no more facilities.
    FacilityLimit = 20,
    /// A tunnel starts on a straight slope.
    TunnelEntrance = 21,
    /// The hill does not allow a tunnel.
    TunnelPath = 22,
    /// The land has its least or greatest height, or a base stands near.
    HeightLimit = 23,
    /// Notice: the funds are short for the bridge, so the route ends before it.
    BridgeFunds = 24,
    /// Notice: the funds are short for a neighbor connection.
    ConnectionFunds = 25,
    /// The player declined the bridge and nothing remains.
    Declined = 26,
    /// Damaged bridge or network data.
    Malformed = 27,
    /// Notice: the tree friends protest.
    Protest = 28,
    Internal = 99,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Refused = 0,
    Ready = 1,
    /// The plan needs an answer in `Request::bridge` or `Request::connection`.
    Question = 2,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Question {
    None = 0,
    Bridge = 1,
    Connection = 2,
}

/// What a plan does to one tile.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    Refused = 0,
    Placed = 1,
    /// A route uses the network that is already there, for free.
    Reused = 2,
    /// A tile outside the selection that also changes.
    Affected = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct Tile {
    pub point: Vec2i,
    pub mark: Mark,
    pub reason: Reason,
    /// The building, underground, zone or height value of the tile after the edit.
    pub value: i64,
}

/// A tool on the map. `tool` is group * 12 + subtool.
#[derive(Clone, Copy, Debug)]
pub struct Request {
    pub tool: i64,
    pub start: Vec2i,
    pub finish: Vec2i,
    /// The answer to a bridge question, or -1.
    pub bridge: i64,
    /// The answer to a connection question, or -1.
    pub connection: i64,
    /// The bulldozer clears the pipes and subways.
    pub underground: bool,
    /// A line takes the steps of the original route instead of one turn, and
    /// stops where it cannot go on.
    pub stairs: bool,
}

#[derive(Clone, Debug)]
pub struct Plan {
    pub state: State,
    pub reason: Reason,
    pub question: Question,
    /// What the edit leaves out. The edit is still possible.
    pub notice: Reason,
    pub cost: i64,
    pub funds: i64,
    /// The residential tiles near a nuisance: a chance of 1 in 200 for each to refuse it.
    pub residents: i64,
    /// The water tiles or highway sections that the bridges cross.
    pub span: i64,
    /// Each answer, and the cost of the whole edit with it.
    pub options: Vec<(i64, i64)>,
    pub sounds: Vec<i64>,
    pub tiles: Vec<Tile>,
}

impl Plan {
    fn refused(reason: Reason, session: &Session) -> Self {
        Self {
            state: State::Refused,
            reason,
            question: Question::None,
            notice: Reason::None,
            cost: 0,
            funds: session.city.funds(),
            residents: 0,
            span: 0,
            options: Vec::new(),
            sounds: Vec::new(),
            tiles: Vec::new(),
        }
    }

    fn count(&self, mark: Mark) -> i64 {
        self.tiles.iter().filter(|tile| tile.mark == mark).count() as i64
    }

    /// The numbers of `Engine.plan` in `web/src/engine.ts`: `PLAN_VALUES`
    /// fixed ones, then the options and the sounds.
    pub fn numbers(&self) -> Vec<f64> {
        let mut values = vec![
            self.state as i64,
            self.reason as i64,
            self.question as i64,
            self.notice as i64,
            self.cost,
            self.funds,
            self.count(Mark::Placed),
            self.count(Mark::Refused),
            self.count(Mark::Affected),
            self.residents,
            self.span,
            self.options.len() as i64,
        ];
        values.extend(self.options.iter().flat_map(|(answer, cost)| [*answer, *cost]));
        values.extend(&self.sounds);

        values.into_iter().map(|value| value as f64).collect()
    }

    /// x, y, mark, reason and value of each tile.
    pub fn rows(&self) -> Vec<[i32; 5]> {
        self.tiles
            .iter()
            .map(|tile| {
                [
                    tile.point.x as i32,
                    tile.point.y as i32,
                    tile.mark as i32,
                    tile.reason as i32,
                    tile.value as i32,
                ]
            })
            .collect()
    }
}

fn shape_of(tool: i64) -> Option<Shape> {
    let (group, subtool) = (tool.div_euclid(MAX_SLOTS_PER_GROUP), tool.rem_euclid(MAX_SLOTS_PER_GROUP));

    TOOLS
        .iter()
        .find(|(_, known, subtools)| *known == group && subtools.contains(&subtool))
        .map(|(shape, _, _)| *shape)
}

/// Pipes and subways lie underground.
fn is_underground(tool: i64) -> bool {
    [group::WATER * MAX_SLOTS_PER_GROUP, group::RAIL * MAX_SLOTS_PER_GROUP + 1].contains(&tool)
}

/// Each tool: number, group, shape, width in tiles, cost of one tile or
/// building, 1 when the city has it, 1 when it lies underground, and the output
/// of a power plant in megawatts, or 0.
pub fn list(session: &Session) -> Vec<[f64; TOOL_VALUES]> {
    TOOLS
        .iter()
        .flat_map(|(shape, group, subtools)| subtools.iter().map(move |subtool| (*shape, *group, *subtool)))
        .filter_map(|(shape, group, subtool)| {
            let entry = catalog::tool(group, subtool)?;
            let tool = group * MAX_SLOTS_PER_GROUP + subtool;
            let cost = match edits::building_tile(group, subtool) {
                Some(_) => landmarks::building_cost(&session.city, entry.cost),
                None => entry.cost,
            };

            Some(
                [
                    tool,
                    group,
                    shape as i64,
                    entry.area,
                    cost,
                    i64::from(edits::is_available(session, group, subtool)),
                    i64::from(is_underground(tool)),
                    output(group, subtool),
                ]
                .map(|value| value as f64),
            )
        })
        .collect()
}

/// The nominal output that a query of the plant shows.
fn output(group: i64, subtool: i64) -> i64 {
    let plant = if group == group::POWER {
        catalog::power_plant_details(subtool)
    } else {
        None
    };

    plant.map_or(0, |details| details.output_mw)
}

/// Which tools of `TOOLS` the city has.
pub fn available(session: &Session) -> Vec<(i64, bool)> {
    TOOLS
        .iter()
        .flat_map(|(_, group, subtools)| subtools.iter().map(move |subtool| (*group, *subtool)))
        .map(|(group, subtool)| (group * MAX_SLOTS_PER_GROUP + subtool, edits::is_available(session, group, subtool)))
        .collect()
}

impl Request {
    fn group(&self) -> i64 {
        self.tool / MAX_SLOTS_PER_GROUP
    }

    fn subtool(&self) -> i64 {
        self.tool % MAX_SLOTS_PER_GROUP
    }

    fn is(&self, group: i64, subtool: i64) -> bool {
        self.group() == group && self.subtool() == subtool
    }

    fn is_highway(&self) -> bool {
        self.is(group::ROADS, HIGHWAY)
    }

    /// The straight parts of a line with one turn, as the design of the page
    /// draws it: first along the longer way, or along x when both are equal.
    fn legs(&self) -> Vec<(Vec2i, Vec2i)> {
        let (start, finish) = if self.is_highway() {
            (snap_anchor(self.start), snap_anchor(self.finish))
        } else {
            (self.start, self.finish)
        };
        let corner = if (finish.x - start.x).abs() >= (finish.y - start.y).abs() {
            Vec2i::new(finish.x, start.y)
        } else {
            Vec2i::new(start.x, finish.y)
        };

        if corner == start || corner == finish {
            vec![(start, finish)]
        } else {
            vec![(start, corner), (corner, finish)]
        }
    }

    /// The tiles between start and finish, as the original map selects them.
    fn path(&self, shape: Shape) -> Vec<Vec2i> {
        match shape {
            Shape::Point => vec![self.finish],
            Shape::Area => {
                let (start, finish) = (self.start, self.finish);

                (start.x.min(finish.x)..=start.x.max(finish.x))
                    .flat_map(|x| (start.y.min(finish.y)..=start.y.max(finish.y)).map(move |y| Vec2i::new(x, y)))
                    .collect()
            }
            Shape::Line => line(self.start, self.finish),
        }
    }

    fn selection(&self, shape: Shape) -> Selection {
        Selection {
            path: self.path(shape),
            // a zone click charges for a tile that it cannot zone; a drag does not
            dragged: true,
            underground: self.underground,
            bridge: self.bridge,
            connection: self.connection,
            // the plan is the question of a tunnel
            confirmation: 1,
            ..Selection::new(self.group(), self.subtool(), self.start, self.finish)
        }
    }
}

/// The tiles along the longer remaining axis at each step.
pub(crate) fn line(start: Vec2i, finish: Vec2i) -> Vec<Vec2i> {
    let mut points = vec![start];
    let mut at = start;

    while at != finish {
        let left = finish - at;

        if left.y.abs() < left.x.abs() {
            at.x += left.x.signum();
        } else {
            at.y += left.y.signum();
        }

        points.push(at);
    }

    points
}

/// What an edit can change in a session.
struct Saved {
    city: City,
    randoms: [i64; 3],
    usage: (i64, i64),
    revisions: (u64, u64),
    undo: Option<Undo>,
}

impl Saved {
    /// Keep the state. The undo moves here, because a new edit drops it.
    fn take(session: &mut Session) -> Self {
        Self {
            city: session.city.clone(),
            randoms: [session.randoms.random.state, session.randoms.lfsr.state, session.randoms.game.state],
            usage: (session.engine.day.power_usage_percent, session.engine.day.water_usage_percent),
            revisions: (session.revision, session.map_revision),
            undo: session.undo.take(),
        }
    }

    /// Put the state back. Gives the city of the edit.
    fn restore(self, session: &mut Session) -> City {
        session.undo = self.undo;
        (session.revision, session.map_revision) = self.revisions;
        (session.engine.day.power_usage_percent, session.engine.day.water_usage_percent) = self.usage;
        [session.randoms.random.state, session.randoms.lfsr.state, session.randoms.game.state] = self.randoms;

        std::mem::replace(&mut session.city, self.city)
    }
}

/// The result of a request.
struct Run {
    outcome: Outcome,
    /// False when a line with one turn ends before its finish, and not because
    /// the player declined a bridge. Such an edit must not stay.
    whole: bool,
}

/// Run the command of a request, or both commands of a line that turns. The
/// caller puts the session back when the result is not whole.
fn run(session: &mut Session, request: &Request, shape: Shape) -> Run {
    if shape != Shape::Line || request.stairs {
        let selection = request.selection(shape);
        let outcome = if request.is(group::BULLDOZER, LEVEL) {
            level(session, selection)
        } else if request.is(group::LANDSCAPE, PLACE_WATER) {
            place_water(session, &selection)
        } else {
            edits::apply(session, &selection)
        };

        return Run { outcome, whole: true };
    }

    let legs = request.legs();

    if let [leg] = legs[..] {
        let outcome = run_leg(session, request, leg, true);
        let whole = reaches(&outcome, leg.1, true) || boolean(&outcome.result, "bridge_cancelled");

        return Run { outcome, whole };
    }

    let (first, second) = (legs[0], legs[1]);
    let before = Undo::capture(session);
    let revisions = (session.revision, session.map_revision);
    let turns = can_turn(&session.city, request, second);
    let outcome = run_leg(session, request, first, false);

    if !reaches(&outcome, first.1, false) {
        let whole = boolean(&outcome.result, "bridge_cancelled");

        return Run { outcome, whole };
    }

    let mut last = if turns {
        run_leg(session, request, second, true)
    } else {
        Outcome::default()
    };
    let whole = reaches(&last, second.1, true) || boolean(&last.result, "bridge_cancelled");
    let kind = last.kind;
    join(outcome, &mut last);

    if last.ok {
        // one edit, with one undo
        session.undo = before.finish(session, kind);
        (session.revision, session.map_revision) = (revisions.0 + 1, revisions.1 + 1);
    }

    Run { outcome: last, whole }
}

/// Run the level command until the tiles are even, or until it brings them no
/// closer, as one edit with one undo. One run moves each tile one level.
fn level(session: &mut Session, mut selection: Selection) -> Outcome {
    let height = |session: &Session, point: Vec2i| session.city.land_altitude(point.x, point.y);
    let target = height(session, selection.start);
    let before = Undo::capture(session);
    let revisions = (session.revision, session.map_revision);
    let mut left = ground::uneven(&session.city, &selection.path, target);
    let mut done: Option<Outcome> = None;

    for _ in 0..ground::MOST_RUNS {
        // the command levels to the height of the start, which can move with its neighbors
        if height(session, selection.start) != target {
            let Some(other) = selection.path.iter().find(|point| height(session, **point) == target) else {
                break;
            };
            selection.start = *other;
        }

        let mut next = edits::apply(session, &selection);

        if !next.ok {
            let Some(done) = &mut done else {
                return next;
            };

            // the funds ended between two runs
            if is_short(&next.result) {
                set(&mut done.result, "skipped_insufficient", Value::Int(1));
            }

            break;
        }

        if let Some(first) = done.take() {
            join_runs(first, &mut next);
        }

        done = Some(next);
        let last = std::mem::replace(&mut left, ground::uneven(&session.city, &selection.path, target));

        if left == 0 || left >= last {
            break;
        }
    }

    let done = done.unwrap_or_default();
    session.undo = before.finish(session, done.kind);
    (session.revision, session.map_revision) = (revisions.0 + 1, revisions.1 + 1);

    done
}

/// Add the runs before to the outcome of the last run. Its effects start after theirs.
fn join_runs(first: Outcome, last: &mut Outcome) {
    last.cost += first.cost;
    set(&mut last.result, "cost", Value::Int(last.cost));
    let mut tiles = ints(&first.result, "tile_indices");
    let mut seen: HashSet<i32> = tiles.iter().copied().collect();
    tiles.extend(ints(&last.result, "tile_indices").into_iter().filter(|index| seen.insert(*index)));
    set(&mut last.result, "tile_indices", Value::Ints32(tiles));
    let mut sounds = items(&first.result, "sound_events");
    sounds.extend(items(&last.result, "sound_events"));
    set(&mut last.result, "sound_events", Value::Array(sounds));
    last.sounds.extend(first.sounds);

    let frames = first.effects.iter().map(|effect| int(effect, "frame", 0) + 1).max().unwrap_or(0);
    let mut effects = first.effects;

    for mut effect in std::mem::take(&mut last.effects) {
        let frame = int(&effect, "frame", 0) + frames;
        set(&mut effect, "frame", Value::Int(frame));
        effects.push(effect);
    }

    last.effects = effects;
}

/// Place water, which is salt only next to salt water.
fn place_water(session: &mut Session, selection: &Selection) -> Outcome {
    let before = Undo::capture(session);
    let flags = session.city.xbit.data.clone();
    let outcome = edits::apply(session, selection);

    if outcome.ok && ground::freshen(&mut session.city, &flags) {
        session.undo = before.finish(session, outcome.kind);
    }

    outcome
}

/// One straight part. The last part may leave the map, or cross the water past
/// its finish as the original does; an earlier part ends at the turn.
fn run_leg(session: &mut Session, request: &Request, (start, finish): (Vec2i, Vec2i), last: bool) -> Outcome {
    let shore = if last {
        Vec::new()
    } else {
        hide_water(&mut session.city, request.is_highway(), start, finish)
    };
    let mut selection = Selection {
        start,
        finish,
        bridge: UNSELECTED,
        connection: if last { request.connection } else { 0 },
        ..request.selection(Shape::Point)
    };
    let mut outcome = edits::apply(session, &selection);

    // a highway without a bridge refuses a bridge type, so answer only when it asks
    if boolean(&outcome.result, "bridge_selection_required") && request.bridge != UNSELECTED {
        selection.bridge = request.bridge;
        outcome = edits::apply(session, &selection);
    }

    for index in shore {
        session.city.xbit.data[index] |= WATER as u8;
    }

    outcome
}

/// Clear the water flag of the tiles around the end of a part, except on the
/// way to it. A route that ends on a shore otherwise goes on over the water.
/// Gives the tiles.
fn hide_water(city: &mut City, highway: bool, start: Vec2i, finish: Vec2i) -> Vec<usize> {
    let (step, offsets) = if highway {
        (2, &SECTION_OFFSETS[..])
    } else {
        (1, &SECTION_OFFSETS[..1])
    };
    let back = Vec2i::new((start.x - finish.x).signum(), (start.y - finish.y).signum());
    let mut hidden = Vec::new();

    for direction in DIRECTIONS.into_iter().filter(|direction| *direction != back) {
        for offset in offsets {
            let point = finish + scaled(direction, step) + *offset;

            if city.index_of(point.x, point.y) >= 0 && city.is_water(point.x, point.y) && city.building_id(point.x, point.y) == tiles::EMPTY
            {
                let index = city.index_of(point.x, point.y) as usize;
                city.xbit.data[index] &= !(WATER as u8);
                hidden.push(index);
            }
        }
    }

    hidden
}

/// Whether the original route could turn at the start of `leg`: it keeps
/// straight on a slope, and a rail does not turn onto a slope. The command
/// itself refuses a turn on a crossing of roads, rails and power lines.
fn can_turn(city: &City, request: &Request, (corner, finish): (Vec2i, Vec2i)) -> bool {
    if request.is_highway() {
        let (buildings, ground, altitude) = (&city.xbld.data, &city.xter.data, &city.altm.data);

        return highway::terrain_section_shape(buildings, ground, altitude, corner, city.map_size) == FLAT_TERRAIN_SHAPE
            && SECTION_OFFSETS.iter().all(|offset| {
                let tile = city.building_id(corner.x + offset.x, corner.y + offset.y);

                tile < tiles::POWER_LINE_FIRST
                    || (highway::is_highway_tile(tile)
                        && !(tiles::HIGHWAY_ROAD_CROSSING_1..=tiles::HIGHWAY_POWER_CROSSING_2).contains(&tile))
            });
    }

    let shape = (city.terrain_id(corner.x, corner.y) & terrain::SHAPE_MASK) as usize;
    let next = corner + Vec2i::new((finish.x - corner.x).signum(), (finish.y - corner.y).signum());
    let grade = city.terrain_id(next.x, next.y) != terrain::FLAT && !city.is_water(next.x, next.y);

    !(TERRAIN_IS_NETWORK_SLOPE[shape] || (grade && request.is(group::RAIL, 0)))
}

/// The fields of the tiles or sections that a route covers on land.
const LAND_FIELDS: [&str; 2] = ["dry_points", "sections"];
const BRIDGE_FIELDS: [&str; 2] = ["bridge_points", "bridge_sections"];

fn reaches(outcome: &Outcome, finish: Vec2i, over_water: bool) -> bool {
    let fields = LAND_FIELDS.iter().chain(BRIDGE_FIELDS.iter().filter(|_| over_water));

    outcome.ok && fields.into_iter().any(|name| points(&outcome.result, name).contains(&finish))
}

/// Add the first part of a line to the outcome of its last part.
fn join(first: Outcome, last: &mut Outcome) {
    // a part that never ran, or that could not leave the turn: the turn is the obstacle
    let stuck = !last.ok && question_of(&last.result).0 == Question::None && !is_short(&last.result);

    if last.result == Value::Nil {
        last.result = first.result.clone();
        set(&mut last.result, "ok", Value::Bool(false));
        set(&mut last.result, "error", Value::Str("network cannot start on this tile".into()));

        for name in ["cost", "dry_cost", "route_cost", "bridge_span_length"] {
            set(&mut last.result, name, Value::Int(0));
        }

        for name in LAND_FIELDS.into_iter().chain(BRIDGE_FIELDS) {
            set(&mut last.result, name, Value::Array(Vec::new()));
        }
    }

    let span = |result: &Value| {
        if boolean(result, "bridge_built") {
            int(result, "bridge_span_length", 0)
        } else {
            0
        }
    };
    let sums = [
        ("cost", int(&last.result, "cost", 0) + first.cost),
        // what a question shows as the cost so far
        ("dry_cost", int(&last.result, "dry_cost", 0) + first.cost),
        ("bridge_span_length", span(&last.result) + span(&first.result)),
    ];

    for (name, sum) in sums {
        set(&mut last.result, name, Value::Int(sum));
    }

    for name in LAND_FIELDS.into_iter().chain(BRIDGE_FIELDS).chain(["sound_events"]) {
        let mut all = items(&first.result, name);

        if stuck && LAND_FIELDS.contains(&name) {
            all.pop();
        }

        all.extend(items(&last.result, name));
        set(&mut last.result, name, Value::Array(all));
    }

    if boolean(&first.result, "bridge_built") {
        set(&mut last.result, "bridge_built", Value::Bool(true));
    }

    last.cost += first.cost;
    last.sounds.extend(first.sounds);
}

/// Whether the funds stopped a route or a bridge.
fn is_short(result: &Value) -> bool {
    ["error", "bridge_error", "continuation_error"]
        .iter()
        .any(|name| text(result, name).starts_with("insufficient funds"))
}

/// A request and the city after it.
struct Trial {
    run: Run,
    city: City,
    changed: bool,
}

/// Run a request and put the session back. `funds` replaces the funds.
fn attempt(session: &mut Session, request: &Request, shape: Shape, funds: Option<i64>) -> Trial {
    let saved = Saved::take(session);
    // the plan shows every tree as gone and does not tell which one a protest
    // keeps: that is a draw of the edit, and it costs the same
    session.city.fixes.protest_keeps_tree = false;

    if let Some(funds) = funds {
        session.city.set_funds(funds);
    }

    let run = run(session, request, shape);
    let changed = session.undo.is_some();

    Trial {
        run,
        city: saved.restore(session),
        changed,
    }
}

/// The question of a command, with its possible answers.
fn question_of(result: &Value) -> (Question, Vec<i64>) {
    if boolean(result, "bridge_selection_required") {
        let mut answers: Vec<i64> = items(result, "bridge_choices")
            .iter()
            .map(|choice| int(choice, "type", UNSELECTED))
            .collect();

        // without a bridge, the route before the water remains
        if !points(result, "dry_points").is_empty() || !points(result, "sections").is_empty() || route_cost(result) > 0 {
            answers.push(BRIDGE_CANCELLED);
        }

        (Question::Bridge, answers)
    } else if boolean(result, "connection_selection_required") {
        (Question::Connection, vec![1, 0])
    } else {
        (Question::None, Vec::new())
    }
}

/// The cost of the route of a command that asks a question.
fn route_cost(result: &Value) -> i64 {
    int(result, "dry_cost", 0) + int(result, "route_cost", 0)
}

/// Run a command that gets every answer it asks for, with ample funds: the
/// first bridge type, and no connection.
fn attempt_answered(session: &mut Session, request: &Request, shape: Shape) -> Trial {
    let mut request = *request;

    loop {
        let trial = attempt(session, &request, shape, Some(AMPLE_FUNDS));

        match question_of(&trial.run.outcome.result) {
            (Question::Bridge, answers) if request.bridge == UNSELECTED => request.bridge = answers[0],
            (Question::Connection, _) if request.connection == UNSELECTED => request.connection = 0,
            _ => return trial,
        }
    }
}

fn points(result: &Value, name: &str) -> Vec<Vec2i> {
    items(result, name)
        .iter()
        .filter_map(|item| match item {
            Value::Vec2i(point) => Some(*point),
            _ => None,
        })
        .collect()
}

/// The sounds that a command itself names, such as the explosions of the bulldozer.
fn events(result: &Value) -> Vec<i64> {
    items(result, "sound_events")
        .iter()
        .filter_map(|item| match item {
            Value::Int(sound) => Some(*sound),
            _ => None,
        })
        .collect()
}

/// What the request would do. The city stays as it is.
pub fn plan(session: &mut Session, request: &Request) -> Result<Plan, String> {
    let shape = shape_of(request.tool).ok_or("This tool is not offered")?;
    let (group, subtool) = (request.group(), request.subtool());
    let edge = session.city.map_size;
    let inside = |point: Vec2i| (0..edge).contains(&point.x) && (0..edge).contains(&point.y);
    let mut plan = Plan::refused(Reason::Outside, session);

    if !inside(request.finish) || (shape != Shape::Point && !inside(request.start)) {
        // no tile to show
    } else if !edits::is_available(session, group, subtool) {
        plan.reason = Reason::Unavailable;
    } else if let Some(tile) = edits::building_tile(group, subtool) {
        plan_building(&mut plan, &session.city, request, tile);
    } else {
        plan_command(&mut plan, session, request, shape);
    }

    if plan.state == State::Refused {
        let error = if plan.reason == Reason::Funds { "insufficient funds" } else { "" };
        plan.sounds = sounds::failure_events(group, subtool, error);
    }

    Ok(plan)
}

/// A building reads the site and does not run its command: the command draws
/// whether the residents refuse, and it scans the power and water of the city.
fn plan_building(plan: &mut Plan, city: &City, request: &Request, tile: i64) {
    let edge = city.map_size;
    let entry = catalog::tool(request.group(), request.subtool());
    let (cost, area) = entry.map_or((0, 1), |entry| (entry.cost, entry.area));
    let site = building::footprint(request.finish, area);
    let fits = building::footprint_is_in_bounds(site, area, edge, city.is_extended());
    let marina = tile == tiles::MARINA;
    let mut water = 0;
    plan.cost = landmarks::building_cost(city, cost);

    for x in site.position.x.max(0)..site.end().x.min(edge) {
        for y in site.position.y.max(0)..site.end().y.min(edge) {
            let point = Vec2i::new(x, y);
            let reason = if fits {
                building_reason(city, point, tile)
            } else {
                Reason::Outside
            };
            water += i64::from(city.is_water(x, y));
            plan.tiles.push(Tile {
                point,
                mark: if reason == Reason::None { Mark::Placed } else { Mark::Refused },
                reason,
                value: tile,
            });
        }
    }

    let refused = plan.tiles.iter().find(|tile| tile.reason != Reason::None).map(|tile| tile.reason);

    if refused.is_none() && marina && (water == 0 || water == area * area) {
        for tile in &mut plan.tiles {
            (tile.mark, tile.reason) = (Mark::Refused, Reason::Shore);
        }

        plan.reason = Reason::Shore;
    } else {
        plan.reason = refused.unwrap_or(Reason::None);
    }

    let records = facilities::individual_record_budget(city);

    if plan.cost != 0 && plan.funds < plan.cost {
        plan.reason = Reason::Funds;
    } else if plan.reason == Reason::None && !facilities::record_available(&city.xmic.data, tile, records) {
        plan.reason = Reason::FacilityLimit;
    } else if plan.reason == Reason::None {
        plan.state = State::Ready;
    }

    if NUISANCES.contains(&tile) {
        plan.residents = residents_near(city, site.position, area).min(NUISANCE_ODDS);
    }
}

fn building_reason(city: &City, point: Vec2i, tile: i64) -> Reason {
    let old = city.building_id(point.x, point.y);
    let water = city.is_water(point.x, point.y);

    if old == tiles::RADIOACTIVE_WASTE {
        Reason::Waste
    } else if old >= tiles::FIRST_ROAD || old == tiles::SMALL_PARK || (tile == tiles::SMALL_PARK && old > tiles::TREE_LAST) {
        Reason::Occupied
    } else if city.zone_id(point.x, point.y) == zone::MILITARY {
        Reason::Military
    } else if tile == tiles::MARINA && water {
        Reason::None
    } else if water {
        Reason::Water
    } else if city.terrain_id(point.x, point.y) != terrain::FLAT {
        Reason::Slope
    } else {
        Reason::None
    }
}

/// As the building command counts them with `Fixes::nuisance_reach_from_site`.
fn residents_near(city: &City, origin: Vec2i, area: i64) -> i64 {
    let span = |at: i64| (at - NUISANCE_REACH).max(0)..(at + area + NUISANCE_REACH).min(city.map_size);

    span(origin.x)
        .flat_map(|x| span(origin.y).map(move |y| (x, y)))
        .filter(|(x, y)| [zone::LIGHT_RESIDENTIAL, zone::DENSE_RESIDENTIAL].contains(&city.zone_id(*x, *y)))
        .count() as i64
}

fn plan_command(plan: &mut Plan, session: &mut Session, request: &Request, shape: Shape) {
    let trial = attempt(session, request, shape, None);
    let result = &trial.run.outcome.result;
    let (question, answers) = question_of(result);
    let mut request = *request;

    if question == Question::None {
        describe(plan, &session.city, &trial, &request, shape);

        if plan.reason != Reason::Funds {
            return;
        }
    } else {
        plan.question = question;
        plan.state = State::Question;
        plan.reason = Reason::None;
        plan.cost = route_cost(result);

        for answer in answers {
            let mut answered = request;

            match question {
                Question::Bridge => answered.bridge = answer,
                _ => answered.connection = answer,
            }

            let trial = attempt_answered(session, &answered, shape);

            // a line with one turn offers only the answers that take it to its finish
            if trial.run.whole && (trial.run.outcome.ok || request.stairs) {
                plan.options.push((answer, trial.run.outcome.cost));
            }
        }

        // a bridge that leads nowhere is no question
        match plan.options.iter().find(|option| option.0 != BRIDGE_CANCELLED) {
            Some(option) if question == Question::Bridge => request.bridge = option.0,
            Some(_) => {}
            None => plan.state = State::Refused,
        }
    }

    // show the tiles of an edit that waits for an answer or for funds
    let mut shown = plan.clone();
    let trial = attempt_answered(session, &request, shape);
    describe(&mut shown, &session.city, &trial, &request, shape);
    plan.tiles = shown.tiles;
    plan.span = shown.span;

    if question != Question::None && plan.state == State::Refused {
        (plan.question, plan.reason, plan.cost) = (Question::None, shown.reason, 0);
        plan.options.clear();
    } else if plan.reason == Reason::Funds && shown.state == State::Ready {
        plan.cost = shown.cost;
    } else if plan.reason == Reason::Funds && !request.stairs && shape == Shape::Line {
        // more funds would not help
        (plan.reason, plan.cost) = (shown.reason, 0);
    }
}

/// Put the result of a command in the plan. `city` is the city before it.
fn describe(plan: &mut Plan, city: &City, trial: &Trial, request: &Request, shape: Shape) {
    let result = &trial.run.outcome.result;
    let ok = trial.run.outcome.ok;
    plan.cost = if ok { trial.run.outcome.cost } else { int(result, "cost", 0) };
    plan.span = if boolean(result, "bridge_built") {
        int(result, "bridge_span_length", 0)
    } else {
        0
    };
    plan.tiles = if shape == Shape::Line {
        route_tiles(city, trial, request)
    } else {
        selected_tiles(city, trial, request, shape)
    };
    plan.reason = Reason::None;
    plan.state = State::Ready;

    if shape == Shape::Line && !request.stairs && !(ok && trial.run.whole) {
        plan.state = State::Refused;
        plan.reason = line_reason(plan, result);
        plan.cost = 0;
    } else if !ok {
        plan.state = State::Refused;
        plan.reason = reason_of(&text(result, "error"));

        // the tiles know more than "nothing would change"
        if plan.reason == Reason::NoChange
            && let Some(tile) = plan.tiles.iter().find(|tile| tile.reason != Reason::NoChange)
        {
            plan.reason = tile.reason;
        }
    } else if !trial.changed || !plan.tiles.iter().any(|tile| tile.mark != Mark::Refused) {
        plan.state = State::Refused;
        plan.reason = Reason::NoChange;
        plan.cost = 0;
    } else {
        plan.notice = notice_of(result);
    }
}

/// Why a line with one turn does not reach its finish: the text of the command
/// when it says it, else the first tile with an obstacle.
fn line_reason(plan: &Plan, result: &Value) -> Reason {
    if is_short(result) {
        return Reason::Funds;
    }

    let error = [text(result, "error"), text(result, "continuation_error")]
        .into_iter()
        .find(|error| !error.is_empty());
    let known = error.map_or(Reason::RouteBlocked, |error| reason_of(&error));

    if known != Reason::RouteBlocked {
        return known;
    }

    plan.tiles
        .iter()
        .map(|tile| tile.reason)
        .find(|reason| ![Reason::None, Reason::RouteBlocked].contains(reason))
        .unwrap_or(known)
}

fn notice_of(result: &Value) -> Reason {
    if !text(result, "bridge_error").is_empty() {
        return Reason::BridgeFunds;
    }

    if !text(result, "connection_error").is_empty() {
        return Reason::ConnectionFunds;
    }

    let stopped = text(result, "continuation_error");

    if !stopped.is_empty() {
        return reason_of(&stopped);
    }

    if boolean(result, "stopped_early") && !boolean(result, "bridge_cancelled") {
        return Reason::RouteBlocked;
    }

    if int(result, "skipped_insufficient", 0) > 0 {
        return Reason::Funds;
    }

    Reason::None
}

/// The tiles of a road, rail, power line, pipe, subway or highway: what the
/// route covers, then the rest of the way to the finish.
fn route_tiles(city: &City, trial: &Trial, request: &Request) -> Vec<Tile> {
    let edge = city.map_size;
    let highway = request.is_highway();
    let layer = |city: &City, point: Vec2i| {
        if is_underground(request.tool) {
            city.underground_id(point.x, point.y)
        } else {
            city.building_id(point.x, point.y)
        }
    };
    let result = &trial.run.outcome.result;
    let covered: Vec<Vec2i> = ["dry_points", "bridge_points", "sections", "bridge_sections"]
        .iter()
        .flat_map(|name| points(result, name))
        .collect();
    let (start, finish) = if highway {
        (snap_anchor(request.start), snap_anchor(request.finish))
    } else {
        (request.start, request.finish)
    };
    let straight = |start, finish| {
        if highway {
            highway_line(start, finish)
        } else {
            line(start, finish)
        }
    };
    let nearest = covered
        .iter()
        .min_by_key(|point| (finish.x - point.x).abs() + (finish.y - point.y).abs());
    // the route can end past the finish, on the far bank of a bridge
    let rest: Vec<Vec2i> = match nearest {
        _ if !request.stairs => request
            .legs()
            .into_iter()
            .flat_map(|(start, finish)| straight(start, finish))
            .collect(),
        None => straight(start, finish),
        Some(_) if covered.contains(&finish) => Vec::new(),
        Some(last) => straight(*last, finish).into_iter().skip(1).collect(),
    };
    let widen = |anchors: Vec<Vec2i>| -> Vec<Vec2i> {
        if highway {
            anchors
                .iter()
                .flat_map(|anchor| SECTION_OFFSETS.map(|offset| *anchor + offset))
                .collect()
        } else {
            anchors
        }
    };
    let mut seen = HashSet::new();
    let mut rows = Vec::new();

    for (points, placed) in [(widen(covered), true), (widen(rest), false)] {
        for point in points {
            if city.index_of(point.x, point.y) < 0 || !seen.insert(point.x * edge + point.y) {
                continue;
            }

            let (before, after) = (layer(city, point), layer(&trial.city, point));
            let (mark, reason) = if placed && before != 0 && before == after {
                (Mark::Reused, Reason::None)
            } else if placed {
                (Mark::Placed, Reason::None)
            } else {
                (Mark::Refused, route_reason(city, point, is_underground(request.tool)))
            };
            rows.push(Tile {
                point,
                mark,
                reason,
                value: after,
            });
        }
    }

    rows
}

/// `line` for the 2 by 2 sections of a highway.
fn highway_line(start: Vec2i, finish: Vec2i) -> Vec<Vec2i> {
    let half = |point: Vec2i| Vec2i::new(point.x / 2, point.y / 2);

    line(half(start), half(finish))
        .into_iter()
        .map(|point| Vec2i::new(point.x * 2, point.y * 2))
        .collect()
}

/// Why a route may not reach a tile. The command does not say it.
fn route_reason(city: &City, point: Vec2i, underground: bool) -> Reason {
    let (x, y) = (point.x, point.y);
    let building = city.building_id(x, y);

    if city.zone_id(x, y) == zone::MILITARY {
        Reason::Military
    } else if underground {
        if city.underground_id(x, y) != under::EMPTY {
            Reason::Occupied
        } else if city.terrain_id(x, y) & terrain::SHAPE_MASK != terrain::FLAT {
            Reason::Slope
        } else {
            Reason::RouteBlocked
        }
    } else if city.is_water(x, y) {
        Reason::Water
    } else if building == tiles::RADIOACTIVE_WASTE {
        Reason::Waste
    } else if building > tiles::SMALL_PARK {
        Reason::Occupied
    } else if city.terrain_id(x, y) != terrain::FLAT {
        Reason::Slope
    } else {
        Reason::RouteBlocked
    }
}

/// The tiles of every other command: the selection, and what else changes.
fn selected_tiles(city: &City, trial: &Trial, request: &Request, shape: Shape) -> Vec<Tile> {
    let edge = city.map_size;
    let after = &trial.city;
    let index = |point: Vec2i| point.x * edge + point.y;
    let result = &trial.run.outcome.result;
    let mut selected = request.path(shape);

    if request.is(group::ROADS, TUNNEL) && trial.run.outcome.ok {
        selected = points(result, "points");
    }

    let changed: HashSet<i64> = ints(result, "tile_indices").into_iter().map(i64::from).collect();
    let terrain_tool = request.group() == group::BULLDOZER && ![DEMOLISH, DEZONE].contains(&request.subtool());
    let zone_tool = edits::zone_type(request.group(), request.subtool()) >= 0;
    let value = |point: Vec2i| {
        if terrain_tool {
            after.land_altitude(point.x, point.y)
        } else if zone_tool {
            after.zone_id(point.x, point.y)
        } else if request.underground {
            after.underground_id(point.x, point.y)
        } else {
            after.building_id(point.x, point.y)
        }
    };
    let raised = |point: Vec2i| city.land_altitude(point.x, point.y) != after.land_altitude(point.x, point.y);
    let placed = |point: Vec2i| match shape {
        _ if !trial.run.outcome.ok => false,
        Shape::Area if terrain_tool => raised(point),
        Shape::Area => changed.contains(&index(point)),
        _ => true,
    };
    let refusal = |point: Vec2i| tile_reason(city, request, point, zone_tool, terrain_tool, result);
    let mut rows: Vec<Tile> = selected
        .iter()
        .map(|point| {
            let placed = placed(*point);

            Tile {
                point: *point,
                mark: if placed { Mark::Placed } else { Mark::Refused },
                reason: if placed { Reason::None } else { refusal(*point) },
                value: value(*point),
            }
        })
        .collect();

    if request.group() == group::BULLDOZER && trial.run.outcome.ok {
        let known: HashSet<i64> = selected.iter().map(|point| index(*point)).collect();
        let mut others: Vec<i64> = changed.difference(&known).copied().collect();
        others.sort_unstable();
        // a new slope alone takes nothing from the player
        rows.extend(
            others
                .into_iter()
                .map(|index| Vec2i::new(index / edge, index % edge))
                .filter_map(|point| {
                    let (x, y) = (point.x, point.y);
                    let lost = raised(point)
                        || city.building_id(x, y) != after.building_id(x, y)
                        || city.underground_id(x, y) != after.underground_id(x, y)
                        || city.zone_id(x, y) != after.zone_id(x, y);

                    lost.then(|| Tile {
                        point,
                        mark: Mark::Affected,
                        reason: Reason::None,
                        value: value(point),
                    })
                }),
        );
    }

    rows
}

/// Why a command left a selected tile as it was.
fn tile_reason(city: &City, request: &Request, point: Vec2i, zone_tool: bool, terrain_tool: bool, result: &Value) -> Reason {
    let (x, y) = (point.x, point.y);
    let building = city.building_id(x, y);
    let water = city.is_water(x, y);
    let short = int(result, "skipped_insufficient", 0) > 0 || text(result, "error") == "insufficient funds";
    let otherwise = if short { Reason::Funds } else { Reason::NoChange };
    let marker = overlay::marker_at(&city.xtxt.data, city.index_of(x, y));

    if city.zone_id(x, y) == zone::MILITARY {
        return Reason::Military;
    }

    if terrain_tool {
        let height = city.land_altitude(x, y);
        let level = request.subtool() == LEVEL && height == city.land_altitude(request.start.x, request.start.y);

        return if short || level { otherwise } else { Reason::HeightLimit };
    }

    if zone_tool {
        return if water {
            Reason::Water
        } else if building == tiles::RADIOACTIVE_WASTE {
            Reason::Waste
        } else if building >= tiles::FIRST_ROAD || building == tiles::SMALL_PARK {
            Reason::Occupied
        } else if city.terrain_id(x, y) != terrain::FLAT {
            Reason::Slope
        } else {
            otherwise
        };
    }

    if request.group() == group::BULLDOZER {
        return if marker == CONNECTION_MARKER {
            Reason::Protected
        } else if building == tiles::RADIOACTIVE_WASTE && !request.underground {
            Reason::Waste
        } else if building == tiles::EMPTY && !water {
            Reason::NoChange
        } else {
            otherwise
        };
    }

    if request.group() == group::LANDSCAPE {
        let trees = request.subtool() == 0;

        return if water {
            if trees { Reason::Water } else { Reason::NoChange }
        } else if building == tiles::RADIOACTIVE_WASTE {
            Reason::Waste
        } else if building >= tiles::SMALL_PARK {
            Reason::Occupied
        } else if [terrain::WATERFALL, terrain::FORBIDDEN_COAST].contains(&city.terrain_id(x, y)) {
            Reason::Water
        } else if !trees && marker != 0 {
            Reason::Protected
        } else {
            otherwise
        };
    }

    // one place: the command says why
    let reason = reason_of(&text(result, "error"));

    if reason == Reason::Occupied && building == tiles::RADIOACTIVE_WASTE {
        Reason::Waste
    } else if reason == Reason::Slope && water {
        Reason::Water
    } else {
        reason
    }
}

/// The reason of each error text of the commands.
pub fn reason_of(error: &str) -> Reason {
    if error.starts_with("All ") && error.contains("facility records are in use") {
        return Reason::FacilityLimit;
    }

    match error {
        "insufficient funds" => Reason::Funds,
        "insufficient funds for the bridge" | "insufficient funds for the highway bridge" => Reason::BridgeFunds,
        "bridge start is outside the city"
        | "building does not fit inside the map"
        | "connection is outside the city"
        | "highway is outside the city"
        | "hydroelectric site is outside the city"
        | "network path is outside the city"
        | "on-ramp is outside the city"
        | "terrain path is outside the city"
        | "tunnel entrance is outside the city"
        | "zone rectangle is outside the city" => Reason::Outside,
        "connection site is not clear terrain"
        | "highway terrain grade is invalid"
        | "on-ramp site is not clear terrain"
        | "site is not clear" => Reason::Slope,
        "cannot zone water" => Reason::Water,
        "connection site contains a protected building"
        | "on-ramp site contains a protected building"
        | "site contains a protected tile"
        | "tunnel entrance contains a protected building"
        | "waterfall already contains a building"
        // a metropolis reward stands in the way; its result has no text
        | "" => Reason::Occupied,
        "site is in a military zone" => Reason::Military,
        "tool is not available in this city" => Reason::Unavailable,
        "cannot zone this tile" => Reason::Waste,
        "no eligible terrain changed" | "no eligible tiles changed" | "no eligible tiles would change" => Reason::NoChange,
        "highway cannot start on this section" | "network cannot start on this tile" | "network route is empty" => {
            Reason::RouteBlocked
        }
        "bridge does not face open water"
        | "bridge does not reach another bank"
        | "bridge must start on shoreline terrain"
        | "bridge path contains a structure"
        | "bridge shoreline shape is not eligible"
        | "highway bridge bank terrain is invalid"
        | "highway bridge does not face open water"
        | "highway bridge does not reach another bank"
        | "highway bridge path contains a structure"
        | "highway bridge start contains a structure"
        | "highway bridge start terrain is invalid" => Reason::BridgeSite,
        "highway bridge is not available" | "selected bridge type is not available" | "selected highway bridge is not available" => {
            Reason::BridgeType
        }
        "neighbor connection is not available" => Reason::ConnectionSite,
        "on-ramp requires perpendicular highway and road neighbors" => Reason::RampSite,
        "hydroelectric power requires a waterfall" => Reason::Waterfall,
        "connection requires an adjacent rail or subway" => Reason::RailSite,
        "marina must span land and water" => Reason::Shore,
        "residents rejected this site" => Reason::Residents,
        "tunnel entrance requires a cardinal slope" => Reason::TunnelEntrance,
        "tunnel cannot reach an opposite slope"
        | "tunnel entrance conflicts with an underground network"
        | "tunnel path conflicts with an underground network"
        | "tunnel path conflicts with another tunnel"
        | "tunnel path is too deep" => Reason::TunnelPath,
        "no terrain height changed" => Reason::HeightLimit,
        "bridge selection canceled" => Reason::Declined,
        "reinforced bridge or network data is malformed" => Reason::Malformed,
        _ => Reason::Internal,
    }
}

/// The neighbor connection that an edit built: the engine counts them.
pub type Connection = Option<&'static str>;

/// Make the edit of the request, and give its effects, the dust and smoke, too.
/// A request whose plan is not ready changes nothing.
pub fn build(session: &mut Session, request: &Request) -> Result<(Plan, Connection, Vec<Value>), String> {
    let mut plan = plan(session, request)?;
    plan.residents = 0;

    if plan.state != State::Ready {
        return Ok((plan, None, Vec::new()));
    }

    let shape = shape_of(request.tool).ok_or("This tool is not offered")?;
    let bent = shape == Shape::Line && !request.stairs;
    let saved = bent.then(|| Saved::take(session));
    let Run { outcome, whole } = run(session, request, shape);

    // the plan made the same edit, so this does not happen; never leave half a line
    if let Some(saved) = saved
        && !(outcome.ok && whole)
    {
        saved.restore(session);

        return Ok((Plan::refused(Reason::Internal, session), None, Vec::new()));
    }

    let result = &outcome.result;
    plan.funds = session.city.funds();
    plan.cost = if outcome.ok { outcome.cost } else { 0 };
    // the outcome reads only packed arrays, and the commands store their events in a plain one
    plan.sounds = events(result);
    plan.sounds.extend(outcome.sounds.iter().copied());
    // one explosion for each cleared tile is one sound
    let mut heard = HashSet::new();
    plan.sounds.retain(|sound| heard.insert(*sound));

    if !outcome.ok {
        plan.state = State::Refused;
        plan.reason = reason_of(&text(result, "error"));

        if plan.reason == Reason::Residents {
            plan.sounds = events(result);
        }

        return Ok((plan, None, Vec::new()));
    }

    let effects = outcome.effects;

    if int(result, "easter_events", 0) > 0 {
        plan.notice = Reason::Protest;

        for tile in &mut plan.tiles {
            tile.value = session.city.building_id(tile.point.x, tile.point.y);
        }
    }

    if !boolean(result, "connection_built") {
        return Ok((plan, None, effects));
    }

    let kind = if int(result, "mode", -1) == MODE_ROAD {
        "commerce"
    } else {
        "industry"
    };
    session.with_engine(|engine| engine.change_connection_count(kind, 1));

    Ok((plan, Some(kind), effects))
}

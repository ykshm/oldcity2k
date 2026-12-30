//! The city tools for the page: the list of tools, the plan of an edit before
//! it is made, and the edit. The commands are in `sc2k_game::edits` and
//! `sc2k_sim::sim::tools`. A plan runs the command and puts the city back, so
//! the plan and the edit agree. Every value is a number; `docs/web-port/stage3.md`
//! lists them.

use sc2k_game::edits::{self, Outcome, Selection, UNSELECTED};
use sc2k_game::session::Session;
use sc2k_game::values::{boolean, int, ints, items, text};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::geom::Vec2i;
use sc2k_sim::sim::ids::building_tile_ids as tiles;
use sc2k_sim::sim::ids::sc2overlay_layout::CONNECTION_MARKER;
use sc2k_sim::sim::ids::sc2zone_layout as zone;
use sc2k_sim::sim::ids::terrain_tile_ids as terrain;
use sc2k_sim::sim::ids::underground_tile_ids as under;
use sc2k_sim::sim::tools::catalog::{self, MAX_SLOTS_PER_GROUP};
use sc2k_sim::sim::tools::commands::building::{self, facilities};
use sc2k_sim::sim::tools::commands::network::bridge::BRIDGE_CANCELLED;
use sc2k_sim::sim::tools::highway::{SECTION_OFFSETS, snap_anchor};
use sc2k_sim::sim::tools::ids::group;
use sc2k_sim::sim::tools::network::MODE_ROAD;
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
const DEZONE: i64 = 4;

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
pub const TOOL_VALUES: usize = 7;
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
/// building, 1 when the city has it, and 1 when it lies underground.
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
                ]
                .map(|value| value as f64),
            )
        })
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
fn line(start: Vec2i, finish: Vec2i) -> Vec<Vec2i> {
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

/// A command and the city after it.
struct Trial {
    outcome: Outcome,
    city: City,
    changed: bool,
}

/// Run a command and put the session back. `funds` replaces the funds.
fn attempt(session: &mut Session, selection: &Selection, funds: Option<i64>) -> Trial {
    let city = session.city.clone();
    let randoms = [session.randoms.random.state, session.randoms.lfsr.state, session.randoms.game.state];
    let usage = (session.engine.day.power_usage_percent, session.engine.day.water_usage_percent);
    let revisions = (session.revision, session.map_revision);
    let undo = session.undo.take();

    if let Some(funds) = funds {
        session.city.set_funds(funds);
    }

    let outcome = edits::apply(session, selection);
    let changed = session.undo.is_some();
    session.undo = undo;
    (session.revision, session.map_revision) = revisions;
    (session.engine.day.power_usage_percent, session.engine.day.water_usage_percent) = usage;
    [session.randoms.random.state, session.randoms.lfsr.state, session.randoms.game.state] = randoms;

    Trial {
        outcome,
        city: std::mem::replace(&mut session.city, city),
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
        let trial = attempt(session, &request.selection(shape), Some(AMPLE_FUNDS));

        match question_of(&trial.outcome.result) {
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
        plan.residents = residents_near(city, request.finish, area).min(NUISANCE_ODDS);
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

fn residents_near(city: &City, selected: Vec2i, area: i64) -> i64 {
    let span = |at: i64| (at - NUISANCE_REACH).max(0)..(at + area + NUISANCE_REACH).min(city.map_size);

    span(selected.x)
        .flat_map(|x| span(selected.y).map(move |y| (x, y)))
        .filter(|(x, y)| [zone::LIGHT_RESIDENTIAL, zone::DENSE_RESIDENTIAL].contains(&city.zone_id(*x, *y)))
        .count() as i64
}

fn plan_command(plan: &mut Plan, session: &mut Session, request: &Request, shape: Shape) {
    let trial = attempt(session, &request.selection(shape), None);
    let result = &trial.outcome.result;
    let (question, answers) = question_of(result);
    plan.question = question;

    if question != Question::None {
        plan.state = State::Question;
        plan.reason = Reason::None;
        plan.cost = route_cost(result);
        plan.options = answers
            .into_iter()
            .map(|answer| {
                let mut request = *request;

                match question {
                    Question::Bridge => request.bridge = answer,
                    _ => request.connection = answer,
                }

                (answer, attempt_answered(session, &request, shape).outcome.cost)
            })
            .collect();
    } else {
        describe(plan, &session.city, &trial, request, shape);
    }

    // show the tiles of an edit that waits for an answer or for funds
    if question != Question::None || plan.reason == Reason::Funds {
        let mut shown = plan.clone();
        let trial = attempt_answered(session, request, shape);
        describe(&mut shown, &session.city, &trial, request, shape);
        plan.tiles = shown.tiles;
        plan.span = shown.span;

        if plan.reason == Reason::Funds && trial.outcome.ok {
            plan.cost = shown.cost;
        }
    }
}

/// Put the result of a command in the plan. `city` is the city before it.
fn describe(plan: &mut Plan, city: &City, trial: &Trial, request: &Request, shape: Shape) {
    let result = &trial.outcome.result;
    let ok = trial.outcome.ok;
    plan.cost = if ok { trial.outcome.cost } else { int(result, "cost", 0) };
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

    if !ok {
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
    let result = &trial.outcome.result;
    let covered: Vec<Vec2i> = ["dry_points", "bridge_points", "sections", "bridge_sections"]
        .iter()
        .flat_map(|name| points(result, name))
        .collect();
    let (start, finish) = if highway {
        (snap_anchor(request.start), snap_anchor(request.finish))
    } else {
        (request.start, request.finish)
    };
    // the route can end past the finish, on the far bank of a bridge
    let way = if highway {
        highway_line(start, finish)
    } else {
        line(start, finish)
    };
    let nearest = covered
        .iter()
        .min_by_key(|point| (finish.x - point.x).abs() + (finish.y - point.y).abs());
    let rest: Vec<Vec2i> = match nearest {
        None => way,
        Some(_) if covered.contains(&finish) => Vec::new(),
        Some(last) if highway => highway_line(*last, finish).into_iter().skip(1).collect(),
        Some(last) => line(*last, finish).into_iter().skip(1).collect(),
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
        if city.underground_id(x, y) == under::EMPTY {
            Reason::RouteBlocked
        } else {
            Reason::Occupied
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
    let result = &trial.outcome.result;
    let mut selected = request.path(shape);

    if request.is(group::ROADS, TUNNEL) && trial.outcome.ok {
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
        _ if !trial.outcome.ok => false,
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

    if request.group() == group::BULLDOZER && trial.outcome.ok {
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
        let level = request.subtool() == 1 && height == city.land_altitude(request.start.x, request.start.y);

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

/// Make the edit of the request. A request whose plan is not ready changes nothing.
pub fn build(session: &mut Session, request: &Request) -> Result<(Plan, Connection), String> {
    let mut plan = plan(session, request)?;
    plan.residents = 0;

    if plan.state != State::Ready {
        return Ok((plan, None));
    }

    let shape = shape_of(request.tool).ok_or("This tool is not offered")?;
    let outcome = edits::apply(session, &request.selection(shape));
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

        return Ok((plan, None));
    }

    if int(result, "easter_events", 0) > 0 {
        plan.notice = Reason::Protest;
    }

    if !boolean(result, "connection_built") {
        return Ok((plan, None));
    }

    let kind = if int(result, "mode", -1) == MODE_ROAD {
        "commerce"
    } else {
        "industry"
    };
    session.with_engine(|engine| engine.change_connection_count(kind, 1));

    Ok((plan, Some(kind)))
}

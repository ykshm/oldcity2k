//! The city on the screen, in one graphics size: any rectangle in full color,
//! and the rectangles that changed since the last look at the simulation. The
//! page keeps the painted pixels. It names the frame of the animations with each
//! paint, and asks where animations show.

use crate::compositor::Compositor;
use crate::filter::Filter;
use crate::graphics::Animations;
use crate::painter::{self, ALL_ALTITUDES, BACKGROUND, UNDERGROUND_BACKGROUND, Use};
use sc2k_render::{Builder, City as PainterCity, Draw, Rect};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::ids::building_tile_ids::DEVELOPED_FIRST;
use sc2k_sim::sim::ids::sc2tile_flags::WATER;
use sc2k_sim::sim::ids::terrain_tile_ids::{SHAPE_MASK, SURFACE_WATER_FIRST};
use sc2k_view::art::CityArt;
use sc2k_view::effects::{Effects, Event};
use sc2k_view::geometry::{HALF_HEIGHT, TOP_MARGIN, divisor, view_size};
use sc2k_view::moving::{marker_cells, moving_draws, things_of};
use sc2k_view::snapshot::painter_city;
use sc2k_view::sync::sync;
use std::collections::HashMap;
use std::sync::Arc;

/// The widest building, in tiles.
const WIDEST_BUILDING: i32 = 4;

/// What makes a draw look different, and the pixels that it covers.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Drawn {
    image: u64,
    rect: Rect,
    shadow: bool,
    floating: i32,
    surface_grid: u16,
}

pub struct Screen {
    builder: Builder,
    view: usize,
    pub width: i32,
    pub height: i32,
    /// The width in tiles of each developed building, or 0.
    building_tiles: [i32; 256],
    /// The ALTM bytes of the last sync.
    altitude_bytes: Vec<u8>,
    /// The draws of each tile at the last sync.
    drawn: Vec<Vec<Drawn>>,
    /// The maps with dry water beds, which the underground view shows.
    beds: Option<PainterCity>,
    /// What the player hides on the surface.
    filter: Filter,
    /// The maps of the city, when the filter changes those of the painter.
    unfiltered: Option<PainterCity>,
    /// The filter changed since the last sync.
    refilter: bool,
    compositor: Compositor,
    /// The planes, ships, monsters, fires and the like of the last sync.
    things: HashMap<usize, Vec<Draw>>,
    /// The dust, smoke and launches that play, and their draws now.
    effects: Effects,
    effect_draws: HashMap<usize, Vec<Draw>>,
    /// The height of the tallest sprite of the art.
    tallest: i32,
    /// What changes from frame to frame, or `None` when the draws changed since.
    animated: Option<Vec<Rect>>,
}

impl Screen {
    /// The ground, or the pipes, subways and tunnels, in graphics size `view`.
    pub fn new(city: &City, art: &CityArt, view: usize, underground: bool) -> Result<Self, String> {
        let mut maps = painter_city(city, ALL_ALTITUDES);
        let mut altitude_bytes = Vec::new();
        // the first sync fills the byte cache; the maps are already current
        sync(&mut maps, city, &mut altitude_bytes);
        let builder = painter::builder(maps, art, view, Use::Screen)?;
        let (width, height) = view_size(view, builder.city.edge);
        let mut building_tiles = [0; 256];

        for building in DEVELOPED_FIRST as usize..256 {
            if let Some(sprite) = builder.sprites.images.get(&((view * 500 + building) as u64 * 2)) {
                building_tiles[building] = sprite.w * divisor(view) / 32;
            }
        }

        let mut screen = Self {
            tallest: builder.sprite_limit.1,
            builder,
            view,
            width,
            height,
            building_tiles,
            altitude_bytes,
            drawn: Vec::new(),
            beds: None,
            filter: Filter::default(),
            unfiltered: None,
            refilter: false,
            compositor: Compositor::default(),
            things: HashMap::new(),
            effects: Effects::default(),
            effect_draws: HashMap::new(),
            animated: None,
        };
        screen.show(city, art, underground)?;

        Ok(screen)
    }

    /// Show the ground, or what lies under it, with the maps of `city` now. The
    /// effects end.
    pub fn show(&mut self, city: &City, art: &CityArt, underground: bool) -> Result<(), String> {
        let altitude_bytes = &mut self.altitude_bytes;
        let unfiltered = &mut self.unfiltered;
        // the underground view hides nothing of the surface
        let filter = if underground { Filter::default() } else { self.filter };
        self.refilter = false;
        self.builder.config.underground = underground;
        // every painted tile is old
        self.builder.edit_city(|maps| {
            refilter(maps, unfiltered, filter);
            let source = unfiltered.as_mut().unwrap_or(maps);
            sync(source, city, altitude_bytes);
            let cells = 0..source.altitude.len();

            if let Some(source) = unfiltered {
                filter.update(source, maps, cells.clone());
            }

            cells.collect()
        });
        self.beds = underground.then(|| beds(&self.builder.city));
        self.effects = Effects::default();
        self.effect_draws.clear();
        self.builder.sprite_limit.1 = self.tallest;
        self.place_moving(city, art, 0, true);
        self.drawn = (0..self.builder.city.altitude.len())
            .map(|cell| self.tile(cell))
            .collect::<Result<_, _>>()?;
        self.animated = None;

        Ok(())
    }

    /// Show another turn of the city, whose maps all changed.
    pub fn turn(&mut self, city: &City, art: &CityArt) -> Result<(), String> {
        self.builder.city = painter_city(city, ALL_ALTITUDES);
        self.unfiltered = None;
        self.show(city, art, self.beds.is_some())
    }

    /// Hide parts of the surface from now on. The next `sync` gives the
    /// rectangles that change. The underground view stays as it is, and `show`
    /// takes the filter when it goes back to the ground.
    pub fn hide(&mut self, filter: Filter) {
        self.refilter |= filter != self.filter && self.beds.is_none();
        self.filter = filter;
    }

    /// Show the frames of these animations from now on, instead of their first.
    pub fn animate(&mut self, animations: Arc<Animations>) {
        self.compositor.animate(animations);
        self.animated = None;
    }

    /// Where the picture changes from frame to frame inside `area`: at most one
    /// rectangle for each region of `edge` pixels, and inside that region.
    pub fn animated(&mut self, area: Rect, edge: i32) -> Vec<Rect> {
        let Self {
            builder,
            drawn,
            compositor,
            animated,
            ..
        } = self;
        let rects = animated.get_or_insert_with(|| {
            drawn
                .iter()
                .flatten()
                .filter(|draw| !draw.shadow)
                .filter_map(|draw| compositor.changes(&builder.sprites, draw.image, draw.rect))
                .collect()
        });
        let area = area.clip(Rect::new(0, 0, self.width, self.height));

        if !area.area() {
            return Vec::new();
        }

        let (left, top) = (area.x / edge, area.y / edge);
        let columns = (area.x + area.w - 1) / edge - left + 1;
        let rows = (area.y + area.h - 1) / edge - top + 1;
        // the least and the greatest x and y
        let mut found: Vec<Option<[i32; 4]>> = vec![None; (columns * rows) as usize];

        for rect in rects.iter().map(|rect| rect.clip(area)).filter(|rect| rect.area()) {
            for row in rect.y / edge..=(rect.y + rect.h - 1) / edge {
                for column in rect.x / edge..=(rect.x + rect.w - 1) / edge {
                    let part = rect.clip(Rect::new(column * edge, row * edge, edge, edge));
                    let slot = &mut found[((row - top) * columns + column - left) as usize];
                    let [x0, y0, x1, y1] = slot.unwrap_or([i32::MAX, i32::MAX, 0, 0]);
                    *slot = Some([x0.min(part.x), y0.min(part.y), x1.max(part.x + part.w), y1.max(part.y + part.h)]);
                }
            }
        }

        found
            .into_iter()
            .flatten()
            .map(|[x0, y0, x1, y1]| Rect::new(x0, y0, x1 - x0, y1 - y0))
            .collect()
    }

    /// The maps of the surface that shows, for the tile under a point.
    pub fn surface(&self) -> &PainterCity {
        self.beds.as_ref().unwrap_or(&self.builder.city)
    }

    /// The RGBA pixels of a rectangle of the picture. Pixels outside the
    /// picture have the background color. `frame` is the frame of the animations.
    pub fn paint(&mut self, bounds: Rect, frame: i64) -> Result<Vec<u8>, String> {
        if !bounds.area() {
            return Err("The rectangle is empty".into());
        }

        let background = if self.beds.is_some() { UNDERGROUND_BACKGROUND } else { BACKGROUND };

        self.compositor.paint(&mut self.builder, bounds, background, frame)
    }

    /// Take the maps and moving objects of `city`. Gives the rectangles whose
    /// pixels changed. `phase` animates the disaster markers, in tenths of a
    /// second; without `vehicles` planes, helicopters, ships and trains hide.
    pub fn sync(&mut self, city: &City, art: &CityArt, phase: i64, vehicles: bool) -> Result<Vec<Rect>, String> {
        let Self {
            builder,
            building_tiles,
            altitude_bytes,
            unfiltered,
            ..
        } = self;
        let filter = self.filter;
        let refiltered = std::mem::take(&mut self.refilter);
        let changed = builder.edit_city(|maps| {
            if refiltered {
                refilter(maps, unfiltered, filter);
            }

            let source = unfiltered.as_mut().unwrap_or(maps);
            let mut changed = sync(source, city, altitude_bytes);

            if refiltered {
                changed = (0..source.altitude.len()).collect();
            } else {
                changed.sort_unstable();
                changed.dedup();
                add_buildings(source, building_tiles, &mut changed);
            }

            if let Some(source) = unfiltered.as_ref().filter(|_| !changed.is_empty()) {
                filter.update(source, maps, changed.iter().copied());
            }

            changed
        });
        if self.beds.is_some() && !changed.is_empty() {
            self.beds = Some(beds(&self.builder.city));
        }

        let edge = self.builder.city.edge;
        let mut look = self.place_moving(city, art, phase, vehicles);

        // a tile also shows its neighbors
        for cell in changed {
            let (x, y) = (cell as i32 / edge, cell as i32 % edge);

            for nx in (x - 1).max(0)..=(x + 1).min(edge - 1) {
                for ny in (y - 1).max(0)..=(y + 1).min(edge - 1) {
                    look.push((nx * edge + ny) as usize);
                }
            }
        }

        let rects = self.look_again(look)?;

        if !rects.is_empty() {
            self.animated = None;
        }

        Ok(rects)
    }

    /// Start lists of effects at `now_msec`. Nothing shows in the underground view.
    pub fn start_effects(&mut self, lists: &[Vec<Event>], art: &CityArt, now_msec: f64) {
        if self.beds.is_some() {
            return;
        }

        for list in lists {
            self.effects
                .show(list, now_msec, &self.builder.city, &art.views[self.view], self.view);
        }
    }

    /// Show the effects as they are at `now_msec`. Gives the rectangles whose
    /// pixels changed.
    pub fn play_effects(&mut self, now_msec: f64) -> Result<Vec<Rect>, String> {
        if self.effects.is_empty() && self.effect_draws.is_empty() {
            return Ok(Vec::new());
        }

        let mut draws = self.effects.draws(now_msec);

        for cell in draws.values_mut() {
            cell.retain(|draw| self.builder.sprites.get(draw.sprite, draw.flip).is_ok());
        }

        let pictures =
            |draws: Option<&Vec<Draw>>| -> Vec<(u64, Rect)> { draws.into_iter().flatten().map(|draw| (draw.image, draw.rect)).collect() };
        let changed: Vec<usize> = self
            .effect_draws
            .keys()
            .chain(draws.keys())
            .copied()
            .filter(|cell| pictures(self.effect_draws.get(cell)) != pictures(draws.get(cell)))
            .collect();

        if changed.is_empty() {
            return Ok(Vec::new());
        }

        self.effect_draws = draws;
        self.reach();
        self.builder.update_moving(self.moving());

        self.look_again(changed)
    }

    /// The painter looks for a tile only as far below a region as its tallest
    /// sprite is high. A launch flies higher.
    fn reach(&mut self) {
        let (edge, part) = (self.builder.city.edge, divisor(self.view));
        let highest = self
            .effect_draws
            .iter()
            .flat_map(|(cell, draws)| {
                let diagonal = *cell as i32 / edge + *cell as i32 % edge;

                draws
                    .iter()
                    .map(move |draw| (TOP_MARGIN + diagonal * HALF_HEIGHT) / part - draw.rect.y)
            })
            .fold(self.tallest, i32::max);
        self.builder.sprite_limit.1 = highest;
    }

    /// The moving objects and the effects over them.
    fn moving(&self) -> HashMap<usize, Vec<Draw>> {
        let mut moving = self.things.clone();

        for (cell, draws) in &self.effect_draws {
            moving.entry(*cell).or_default().extend(draws.iter().cloned());
        }

        moving
    }

    /// Compare the draws of `cells` with those before. Gives the rectangles of
    /// the draws that differ.
    fn look_again(&mut self, mut cells: Vec<usize>) -> Result<Vec<Rect>, String> {
        cells.sort_unstable();
        cells.dedup();
        let mut rects = Vec::new();

        for cell in cells {
            let now = self.tile(cell)?;
            let before = std::mem::replace(&mut self.drawn[cell], now);
            let now = &self.drawn[cell];

            if before == *now {
                continue;
            }

            // draws below the first and above the last difference stay as they were
            let same_start = before.iter().zip(now).take_while(|(a, b)| a == b).count();
            let shorter = before.len().min(now.len()) - same_start;
            let same_end = before
                .iter()
                .rev()
                .zip(now.iter().rev())
                .take(shorter)
                .take_while(|(a, b)| a == b)
                .count();
            let differing = before[same_start..before.len() - same_end]
                .iter()
                .chain(&now[same_start..now.len() - same_end]);
            rects.extend(differing.map(|draw| draw.rect));
        }

        Ok(rects)
    }

    /// Replace the moving objects. Gives the tiles that had or have one. Nothing
    /// moves in the underground view.
    fn place_moving(&mut self, city: &City, art: &CityArt, phase: i64, vehicles: bool) -> Vec<usize> {
        let mut moving = if self.beds.is_some() {
            HashMap::new()
        } else {
            moving_draws(
                self.unfiltered.as_ref().unwrap_or(&self.builder.city),
                &things_of(city),
                &art.views[self.view],
                &marker_cells(city),
                self.view,
                phase,
                i64::from(ALL_ALTITUDES),
                vehicles,
            )
        };

        // the painter keeps a mirrored copy of each flipped sprite
        for draws in moving.values_mut() {
            draws.retain(|draw| self.builder.sprites.get(draw.sprite, draw.flip).is_ok());
        }

        self.things = moving;
        let moving = self.moving();
        let cells = self.builder.moving.keys().chain(moving.keys()).copied().collect();
        self.builder.update_moving(moving);

        cells
    }

    fn tile(&mut self, cell: usize) -> Result<Vec<Drawn>, String> {
        let edge = self.builder.city.edge;
        let draws = self.builder.tile_draws(cell as i32 / edge, cell as i32 % edge)?;

        Ok(draws.iter().map(|draw| self.drawn_as(draw)).collect())
    }

    fn drawn_as(&self, draw: &Draw) -> Drawn {
        Drawn {
            image: draw.image,
            // a shadow uses the indexed sprite, everything else its full-color art
            rect: if draw.shadow {
                draw.rect
            } else {
                self.builder.sprites.artwork_rect(draw)
            },
            shadow: draw.shadow,
            floating: draw.floating,
            surface_grid: draw.surface_grid,
        }
    }
}

/// Give the painter the maps of another filter. `unfiltered` keeps the maps of
/// the city while the filter hides something.
fn refilter(maps: &mut PainterCity, unfiltered: &mut Option<PainterCity>, filter: Filter) {
    let source = unfiltered.take().unwrap_or_else(|| maps.clone());

    if filter.shows_all() {
        *maps = source;
    } else {
        *maps = filter.of(&source);
        *unfiltered = Some(source);
    }
}

/// The maps as the underground view draws them: the land under the water, with
/// the slope of each shore and deep water shape, and no water.
fn beds(maps: &PainterCity) -> PainterCity {
    let mut maps = maps.clone();

    for terrain in &mut maps.terrain {
        *terrain = if i64::from(*terrain) < SURFACE_WATER_FIRST {
            *terrain & SHAPE_MASK as u8
        } else {
            0
        };
    }

    for flags in &mut maps.flags {
        *flags &= !(WATER as u8);
    }

    maps
}

/// Add the anchor tiles of the buildings that stand on the `changed` cells. The
/// anchor paints the ground of its whole lot, and the painter by itself paints
/// only the direct neighbors of a changed cell again.
fn add_buildings(maps: &PainterCity, building_tiles: &[i32; 256], changed: &mut Vec<usize>) {
    let edge = maps.edge;

    for at in 0..changed.len() {
        let (x, y) = (changed[at] as i32 / edge, changed[at] as i32 % edge);

        for (dx, dy) in (0..WIDEST_BUILDING).flat_map(|dx| (0..WIDEST_BUILDING).map(move |dy| (dx, dy))) {
            let (ax, ay) = (x - dx, y + dy);

            if dx.max(dy) > 1 && ax >= 0 && ay < edge {
                let anchor = (ax * edge + ay) as usize;

                if building_tiles[usize::from(maps.buildings[anchor])] > dx.max(dy) {
                    changed.push(anchor);
                }
            }
        }
    }
}

/// The regions of `edge` pixels that `rects` meet inside a picture of `size`,
/// as columns and rows, without repeats.
pub fn regions(rects: &[Rect], edge: i32, size: (i32, i32)) -> Vec<[i32; 2]> {
    let picture = Rect::new(0, 0, size.0, size.1);
    let columns = (size.0 + edge - 1) / edge;
    let rows = (size.1 + edge - 1) / edge;
    let mut dirty = vec![false; (columns * rows) as usize];

    for rect in rects.iter().map(|rect| rect.clip(picture)).filter(|rect| rect.area()) {
        for row in rect.y / edge..=(rect.y + rect.h - 1) / edge {
            for column in rect.x / edge..=(rect.x + rect.w - 1) / edge {
                dirty[(row * columns + column) as usize] = true;
            }
        }
    }

    (0..dirty.len() as i32)
        .filter(|at| dirty[*at as usize])
        .map(|at| [at % columns, at / columns])
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rectangles_name_each_region_once_and_stay_inside_the_picture() {
        let rects = [
            Rect::new(-10, -10, 20, 20),
            Rect::new(0, 0, 1, 1),
            Rect::new(255, 0, 2, 1),
            Rect::new(500, 290, 90, 90),
            Rect::new(-9, 0, 9, 9),
        ];
        assert_eq!(regions(&rects, 256, (520, 300)), [[0, 0], [1, 0], [1, 1], [2, 1]]);
    }
}

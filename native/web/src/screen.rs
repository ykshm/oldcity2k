//! The city on the screen, in one graphics size: any rectangle in full color,
//! and the rectangles that changed since the last look at the simulation. The
//! page keeps the painted pixels.

use crate::painter::{self, ALL_ALTITUDES, BACKGROUND, Use};
use sc2k_render::{Builder, City as PainterCity, Draw, Rect};
use sc2k_sim::sim::city::City;
use sc2k_sim::sim::ids::building_tile_ids::DEVELOPED_FIRST;
use sc2k_view::art::CityArt;
use sc2k_view::geometry::{divisor, view_size};
use sc2k_view::moving::{marker_cells, moving_draws, things_of};
use sc2k_view::snapshot::painter_city;
use sc2k_view::sync::sync;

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
}

impl Screen {
    pub fn new(city: &City, art: &CityArt, view: usize) -> Result<Self, String> {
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
            builder,
            view,
            width,
            height,
            building_tiles,
            altitude_bytes,
            drawn: Vec::new(),
        };
        screen.place_moving(city, art, 0, true);
        screen.drawn = (0..screen.builder.city.altitude.len())
            .map(|cell| screen.tile(cell))
            .collect::<Result<_, _>>()?;

        Ok(screen)
    }

    /// The painted maps, for the tile under a point.
    pub fn maps(&self) -> &PainterCity {
        &self.builder.city
    }

    /// The RGBA pixels of a rectangle of the picture. Pixels outside the
    /// picture have the background color.
    pub fn paint(&mut self, bounds: Rect) -> Result<Vec<u8>, String> {
        if !bounds.area() {
            return Err("The rectangle is empty".into());
        }

        Ok(self.builder.raster_artwork(bounds, BACKGROUND, 1, 0)?.0)
    }

    /// Take the maps and moving objects of `city`. Gives the rectangles whose
    /// pixels changed. `phase` animates the disaster markers, in tenths of a
    /// second; without `vehicles` planes, helicopters, ships and trains hide.
    pub fn sync(&mut self, city: &City, art: &CityArt, phase: i64, vehicles: bool) -> Result<Vec<Rect>, String> {
        let Self {
            builder,
            building_tiles,
            altitude_bytes,
            ..
        } = self;
        let changed = builder.edit_city(|maps| {
            let mut changed = sync(maps, city, altitude_bytes);
            changed.sort_unstable();
            changed.dedup();
            add_buildings(maps, building_tiles, &mut changed);
            changed
        });
        let edge = self.builder.city.edge;
        let mut look = vec![false; self.drawn.len()];

        // a tile also shows its neighbors
        for cell in changed {
            let (x, y) = (cell as i32 / edge, cell as i32 % edge);

            for nx in (x - 1).max(0)..=(x + 1).min(edge - 1) {
                for ny in (y - 1).max(0)..=(y + 1).min(edge - 1) {
                    look[(nx * edge + ny) as usize] = true;
                }
            }
        }

        for cell in self.place_moving(city, art, phase, vehicles) {
            look[cell] = true;
        }

        let mut rects = Vec::new();

        for cell in (0..look.len()).filter(|cell| look[*cell]) {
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

    /// Replace the moving draws. Gives the tiles that had or have one.
    fn place_moving(&mut self, city: &City, art: &CityArt, phase: i64, vehicles: bool) -> Vec<usize> {
        let mut moving = moving_draws(
            &self.builder.city,
            &things_of(city),
            &art.views[self.view],
            &marker_cells(city),
            self.view,
            phase,
            i64::from(ALL_ALTITUDES),
            vehicles,
        );

        // the painter keeps a mirrored copy of each flipped sprite
        for draws in moving.values_mut() {
            draws.retain(|draw| self.builder.sprites.get(draw.sprite, draw.flip).is_ok());
        }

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

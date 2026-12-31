//! The whole city in full color, with the settings of the Godot image export
//! (`IsometricImageRender.create_image` with full-color art): ground under
//! buildings, natural terrain tags, disaster markers as tile sprites, every
//! HD effect, and no moving objects. `builder` also makes the painter of the
//! screen, which `screen` owns.

use crate::filter::Filter;
use sc2k_render::sprites::Sprite;
use sc2k_render::{Builder, City as PainterCity, Config, Rect};
use sc2k_sim::sim::city::City;
use sc2k_view::art::CityArt;
use sc2k_view::geometry::view_size;
use sc2k_view::snapshot::painter_city;

/// The background of the Godot image export.
pub const BACKGROUND: [u8; 4] = [0x18, 0x24, 0x2c, 255];
/// The background of the underground view of the Godot version.
pub const UNDERGROUND_BACKGROUND: [u8; 4] = [255; 4];
/// The palette index of the road material, which traffic covers.
const ROAD: usize = 0xa1;
pub const ALL_ALTITUDES: i32 = 32;
const ALL_EFFECTS: i32 = 7;
/// CPU painting leaves the GPU atlas empty.
const ATLAS_EDGE: i32 = 32;

pub struct Painter {
    builder: Builder,
    /// The pixels of the whole city.
    pub width: i32,
    pub height: i32,
}

impl Painter {
    /// A painter of `city` in graphics size `view`: 0 small, 1 medium, 2 large.
    pub fn new(city: &City, art: &CityArt, view: usize, target: Use) -> Result<Self, String> {
        Self::filtered(city, art, view, target, Filter::default())
    }

    /// `new` without what the filter hides.
    pub fn filtered(city: &City, art: &CityArt, view: usize, target: Use, filter: Filter) -> Result<Self, String> {
        let builder = builder(filter.of(&painter_city(city, ALL_ALTITUDES)), art, view, target)?;
        let (width, height) = view_size(view, builder.city.edge);

        Ok(Self { builder, width, height })
    }

    /// The RGBA pixels of `rows` full rows from row `top`. The rows must be inside the picture.
    pub fn rows(&mut self, top: i32, rows: i32) -> Result<Vec<u8>, String> {
        if top < 0 || rows < 1 || top + rows > self.height {
            return Err("The rows are outside the picture".into());
        }

        let (pixels, _) = self.builder.raster_artwork(Rect::new(0, top, self.width, rows), BACKGROUND, 1, 0)?;

        Ok(pixels)
    }
}

/// Replace the material labels of a colored sprite by the mean of its red,
/// green and blue. The Godot image export does this, because it converts the
/// colored sprite to LA8. The painter reads the labels only to keep the tile
/// grid off water, so the export also draws grid lines over shore water.
fn use_export_labels(sprite: &mut Sprite) {
    for (label, color) in sprite.la.chunks_exact_mut(2).zip(sprite.rgba.chunks_exact(4)) {
        label[0] = (color[..3].iter().map(|value| u16::from(*value)).sum::<u16>() / 3) as u8;
    }
}

/// What a painter paints for.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Use {
    /// The Godot image export: disaster markers as tile sprites, and its labels.
    Export,
    /// The screen: the markers come with the moving objects, and shore water has
    /// no grid lines.
    Screen,
}

/// The painter of `city` in graphics size `view`: 0 small, 1 medium, 2 large.
pub fn builder(city: PainterCity, art: &CityArt, view: usize, target: Use) -> Result<Builder, String> {
    if view > 2 {
        return Err("The graphics size must be 0, 1 or 2".into());
    }

    let config = Config {
        view: view as i32,
        underground: false,
        pipes: true,
        subways: true,
        tunnels: true,
        mains: true,
        redraw_ground: art.hd.as_ref().is_some_and(|hd| hd.redraw_small_highway_ground),
        building_ground: true,
        specials: target == Use::Export,
        individual_traffic: false,
        natural_forests: false,
        tree_shadows: true,
        natural_terrain: true,
        phase: 0,
        effects: ALL_EFFECTS,
    };
    let color = |index: usize| [art.palette[index * 3], art.palette[index * 3 + 1], art.palette[index * 3 + 2], 255];
    let mut images = art.colored(view);

    if target == Use::Export {
        images.values_mut().for_each(use_export_labels);
    }

    let mut builder = Builder::new(city, config, images, color(ROAD), ATLAS_EDGE, false)?;

    // when colors repeat, the last pair wins, as in CityGpuBuildContext.shadow_colors
    for index in (0x74..=0x7e).rev() {
        builder.shadows.insert(color(index), color(0x7e));
    }

    builder.shadows.insert(color(0x5f), color(0x64));

    for (key, artwork) in art.artwork(view) {
        builder.sprite_limit.1 = builder.sprite_limit.1.max(artwork.height);
        builder.sprites.artwork.insert(key, artwork);
    }

    Ok(builder)
}

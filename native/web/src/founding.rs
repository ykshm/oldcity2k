//! A new city: the terrain first, which the page shows and makes again as often
//! as the player wants, and then the city on that terrain.

use crate::events::Kind;
use crate::game::Game;
use crate::landscape;
use crate::painter::{Painter, Use};
use sc2k_game::session::{Session, city_from_document};
use sc2k_sim::formats::document::Document;
use sc2k_sim::formats::sc2::ORIGINAL_EDGE;
use sc2k_sim::sim::city::CHUNK_IDS;
use sc2k_sim::sim::ids::sc2misc_layout as misc;
use sc2k_sim::sim::new_city::setup::{self, Founding};
use sc2k_sim::sim::new_city::{Generated, Options, Preview, preview};
use sc2k_sim::sim::random::{GameLcgRandom, Randoms, SimRandom};
use sc2k_sim::sim::reports::news;
use sc2k_view::art::CityArt;
use std::path::PathBuf;

const ORIGINAL_LAYOUT: &str = "classic";
/// The Godot version plays this sound when the city starts, and opens the first paper.
const START_SOUND: i64 = 513;
const FIRST_PAPER: i64 = 0;
/// The height of the parts of a terrain picture.
const STRIP_ROWS: i32 = 64;

/// The terrain settings of the original: the sliders are 0 through 47.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Terrain {
    pub ocean: bool,
    pub river: bool,
    pub hills: i64,
    pub water: i64,
    pub trees: i64,
}

/// A terrain without a city.
pub struct Draft {
    pub document: Document,
    generated: Generated,
    seed: u64,
    /// The random states after the terrain.
    process: i64,
    game: i64,
    edited: Option<Edited>,
}

/// The terrain that the player changed, and the random state after the edits.
struct Edited {
    document: Document,
    process: i64,
}

impl Draft {
    /// The terrain of `seed`. The same settings and seed always give the same one.
    pub fn new(terrain: Terrain, seed: u64) -> Result<Self, String> {
        let settings = Preview {
            size: ORIGINAL_EDGE,
            native_maps: false,
            terrain: Options {
                ocean: terrain.ocean,
                river: terrain.river,
                hills: terrain.hills,
                water: terrain.water,
                trees: terrain.trees,
                layout: ORIGINAL_LAYOUT.into(),
                features: Vec::new(),
                smooth_slopes: false,
            },
            process_start: draw(seed, 0),
            game_start: draw(seed, 1),
        };
        let (document, generated, process, game) = preview(&settings)?;

        Ok(Self {
            document,
            generated,
            seed,
            process,
            game,
            edited: None,
        })
    }

    /// The terrain with the edits of the player.
    fn shown(&self) -> &Document {
        self.edited.as_ref().map_or(&self.document, |edited| &edited.document)
    }

    /// The terrain in the editor. The Godot version founds the city before it
    /// opens its editor, so the edits draw their random numbers after the founding.
    pub fn edit(&self) -> Result<Game, String> {
        let process = match &self.edited {
            Some(edited) => edited.process,
            None => {
                self.founded(&Founding {
                    difficulty: 1,
                    starting_year: setup::STARTING_YEARS[0],
                    ..Founding::default()
                })?
                .1
            }
        };
        let mut session = Session::from_document(self.shown().clone(), PathBuf::new(), 0);
        session.randoms.random.state = process;

        Ok(Game::new(session))
    }

    /// Keep the terrain of the editor for `picture`, `found` and the next `edit`.
    pub fn keep(&mut self, editor: &mut Game) {
        editor.session.sync_document();
        self.edited = Some(Edited {
            document: editor.session.document.clone(),
            process: editor.session.randoms.random.state,
        });
    }

    /// The city on the terrain without edits, and the random states after the founding.
    fn founded(&self, founding: &Founding) -> Result<(Document, i64, i64), String> {
        let mut process = SimRandom::new(self.process);
        let mut library = GameLcgRandom::new(self.game);
        let founded = setup::create(&self.document, founding, &mut process, Some(&mut library))?;

        Ok((founded.document, process.state, library.state))
    }

    /// Whether the generator made an ocean, and a river.
    pub fn waters(&self) -> [bool; 2] {
        [self.generated.has_ocean, self.generated.has_river]
    }

    /// The numbers of `Engine.makeTerrain` in `web/src/engine.ts`.
    pub fn numbers(&self) -> Vec<f64> {
        if let Some(edited) = &self.edited {
            let [ocean, river] = self.waters();

            return landscape::facts(&city_from_document(&edited.document), ocean, river);
        }

        let Generated {
            has_ocean,
            has_river,
            water_level,
            ref summary,
        } = self.generated;

        [
            summary.water_tiles,
            summary.tree_tiles,
            summary.minimum_altitude,
            summary.maximum_altitude,
            i64::from(has_ocean),
            i64::from(has_river),
            water_level,
        ]
        .map(|value| value as f64)
        .to_vec()
    }

    /// The RGBA pixels of the whole terrain in graphics size `view`, its width and its height.
    pub fn picture(&self, art: &CityArt, view: usize) -> Result<(Vec<u8>, i32, i32), String> {
        let mut painter = Painter::new(&city_from_document(self.shown()), art, view, Use::Screen)?;
        let (width, height) = (painter.width, painter.height);
        let mut pixels = Vec::with_capacity((width * height * 4) as usize);

        // the painter needs several times the memory of what it paints at once
        for top in (0..height).step_by(STRIP_ROWS as usize) {
            pixels.extend(painter.rows(top, STRIP_ROWS.min(height - top))?);
        }

        Ok((pixels, width, height))
    }

    /// Start a city on this terrain. `difficulty` is 1 to 3, and `year` 1900,
    /// 1950, 2000 or 2050. The names keep their ASCII characters; a name without
    /// any becomes the default of the original.
    pub fn found(&self, difficulty: i64, year: i64, name: &str, mayor: &str) -> Result<Game, String> {
        let mut papers = vec![0; misc::SIZE as usize];
        let mut deal = SimRandom::new(draw(self.seed, 2));
        news::initialize_session(&mut papers, || deal.next_u15())?;

        let founding = Founding {
            city_name: ascii(name),
            mayor_name: ascii(mayor),
            difficulty,
            starting_year: year,
            terrain: None,
            newspaper_session: papers,
            island: false,
        };
        let (mut document, mut process, library) = self.founded(&founding)?;

        if let Some(edited) = &self.edited {
            put_edits(&mut document, &self.document, &edited.document);
            process = edited.process;
        }

        // the generators go on from the founding, as in the Godot version
        let mut session = Session::from_document(document, PathBuf::new(), 0);
        session.city = city_from_document(&session.document);
        session.randoms = Randoms::new(process, draw(self.seed, 3) & 0xffff | 1, library);
        session.with_engine(|engine| engine.initialize_loaded_city());

        let mut game = Game::new(session);
        game.events.push(Kind::Sound, 0, vec![START_SOUND, 0, -1, -1, -1]);
        game.events.push(Kind::Newspaper, 0, vec![FIRST_PAPER]);

        Ok(game)
    }
}

/// Put what the editor changed in a founded city. Of the general data it
/// changes single words, such as the sea level and the counts of the tiles, and
/// the founding sets others.
fn put_edits(founded: &mut Document, before: &Document, after: &Document) {
    for id in CHUNK_IDS {
        let (old, new) = (before.payload(id), after.payload(id));

        if old == new {
            continue;
        }

        if let Some(chunk) = founded.find_mut(id) {
            let mut data = new.to_vec();

            if id == "MISC" {
                data.clone_from(&chunk.decoded);

                for at in (0..data.len()).step_by(misc::WORD_SIZE as usize) {
                    let word = at..at + misc::WORD_SIZE as usize;

                    if old[word.clone()] != new[word.clone()] {
                        data[word.clone()].copy_from_slice(&new[word]);
                    }
                }
            }

            chunk.set_decoded(data);
        }
    }
}

/// Independent 32-bit seeds from one number (SplitMix64), so that seeds that
/// follow each other give different terrains.
fn draw(seed: u64, stream: u64) -> i64 {
    let mut value = seed.wrapping_add((stream + 1).wrapping_mul(0x9e37_79b9_7f4a_7c15));
    value = (value ^ (value >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    value = (value ^ (value >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);

    ((value ^ (value >> 31)) & 0xffff_ffff) as i64
}

/// The city file holds only ASCII. The page keeps the name in the player's language.
fn ascii(name: &str) -> String {
    name.chars().filter(|letter| matches!(letter, ' '..='~')).collect()
}

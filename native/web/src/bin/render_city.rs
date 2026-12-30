//! Paints a city natively with the code of the web version, as the reference
//! of the browser output.
//!
//! render_city <graphics folder> <city file> <output> [view] [--sprites]
//!
//! The output is a PNG file, or raw RGBA pixels when its name ends in `.rgba`.
//! With `--sprites` it holds the loaded sprites instead, as
//! `docs/web-port/stage1/godot_reference.gd` writes them.

use sc2k_view::art::CityArt;
use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

const BAND: i32 = 128;

fn main() {
    let mut arguments: Vec<String> = std::env::args().skip(1).collect();
    let sprites = arguments.iter().position(|argument| argument == "--sprites");

    if let Some(at) = sprites {
        arguments.remove(at);
    }

    if !(3..=4).contains(&arguments.len()) {
        eprintln!("usage: render_city <graphics folder> <city file> <output> [view] [--sprites]");
        std::process::exit(2);
    }

    if let Err(error) = run(&arguments, sprites.is_some()) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

fn run(arguments: &[String], sprites: bool) -> Result<(), String> {
    let read = |path: &Path| std::fs::read(path).map_err(|error| format!("{}: {error}", path.display()));
    let root = Path::new(&arguments[0]);
    let mut files = HashMap::new();

    for name in std::iter::once("pack.json".to_string())
        .chain(std::iter::once("palette.png".to_string()))
        .chain(png_names(root, "masters")?)
        .chain(png_names(root, "semantics")?)
    {
        let bytes = read(&root.join(&name))?;
        files.insert(name, bytes);
    }

    let started = Instant::now();
    let masters = sc2k_web::graphics::decode(|path| files.get(path).map(Vec::as_slice))?;
    let decoded = started.elapsed();
    let art = masters.into_art();
    let derived = started.elapsed();
    let output = &arguments[2];

    if sprites {
        return write(output, &sprite_records(&art));
    }

    let city = sc2k_web::open_city(&read(Path::new(&arguments[1]))?)?;
    let view: usize = match arguments.get(3) {
        Some(text) => text.parse().map_err(|_| "The view must be 0, 1 or 2")?,
        None => 2,
    };
    let painting = Instant::now();
    let mut painter = sc2k_web::painter::Painter::new(&city, &art, view)?;
    let mut pixels = Vec::with_capacity(painter.width as usize * painter.height as usize * 4);

    for top in (0..painter.height).step_by(BAND as usize) {
        pixels.extend(painter.rows(top, BAND.min(painter.height - top))?);
    }

    println!(
        "{} x {}: decode {:?}, derive {:?}, paint {:?}",
        painter.width,
        painter.height,
        decoded,
        derived - decoded,
        painting.elapsed()
    );

    if output.ends_with(".rgba") {
        write(output, &pixels)
    } else {
        write(
            output,
            &sc2k_formats::png::encode_rgba(painter.width as u32, painter.height as u32, &pixels)?,
        )
    }
}

fn write(path: &str, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|error| format!("{path}: {error}"))
}

/// The pack paths of the PNG files in one folder of the pack.
fn png_names(root: &Path, folder: &str) -> Result<Vec<String>, String> {
    let entries = std::fs::read_dir(root.join(folder)).map_err(|error| format!("{folder}: {error}"))?;

    Ok(entries
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".png"))
        .map(|name| format!("{folder}/{name}"))
        .collect())
}

/// Each sprite by ID: the ID, width and height, the index pixels, then the art
/// width, height and logical height, and the RGBA pixels.
fn sprite_records(art: &CityArt) -> Vec<u8> {
    let mut out = Vec::new();

    for id in 0..1500 {
        let (Some(sprite), Some(hd)) = (art.sprite(id), art.hd.as_ref().and_then(|hd| hd.sprites.get(&id))) else {
            continue;
        };
        let words = [id as i32, sprite.width as i32, sprite.height as i32];
        out.extend(words.iter().chain(&sprite.pixels).flat_map(|value| value.to_le_bytes()));
        let words = [hd.image.width as i32, hd.image.height as i32, hd.height as i32];
        out.extend(words.iter().flat_map(|value| value.to_le_bytes()));
        out.extend(&hd.image.pixels);
    }

    out
}

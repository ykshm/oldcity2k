//! Reads the graphics pack from a folder, for the native tools and tests.

use crate::graphics::{self, Animations, Masters};
use std::collections::HashMap;
use std::path::Path;

/// The decoded pack of the folder `root`.
pub fn masters(root: &Path) -> Result<Masters, String> {
    let mut files = HashMap::new();

    for name in ["pack.json".to_string(), "palette.png".to_string()]
        .into_iter()
        .chain(png_names(root, "masters")?)
        .chain(png_names(root, "semantics")?)
    {
        let bytes = read(&root.join(&name))?;
        files.insert(name, bytes);
    }

    graphics::decode(|path| files.get(path).map(Vec::as_slice))
}

/// Every animation of the pack of the folder `root`.
pub fn animations(root: &Path) -> Result<Animations, String> {
    let mut files = HashMap::from([("pack.json".to_string(), read(&root.join("pack.json"))?)]);
    let folders = std::fs::read_dir(root.join("animation")).map_err(|error| format!("animation: {error}"))?;

    for folder in folders.flatten() {
        for name in png_names(root, &format!("animation/{}", folder.file_name().to_string_lossy()))? {
            let bytes = read(&root.join(&name))?;
            files.insert(name, bytes);
        }
    }

    let mut animations = Animations::new();
    graphics::decode_animations(|path| files.get(path).map(Vec::as_slice), 0, usize::MAX, &mut animations)?;

    Ok(animations)
}

pub fn read(path: &Path) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|error| format!("{}: {error}", path.display()))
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

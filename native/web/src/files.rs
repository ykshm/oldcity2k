//! Reads the graphics pack from a folder, for the native tools and tests.

use crate::graphics::{self, Masters};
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

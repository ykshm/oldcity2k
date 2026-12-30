//! One file that holds many files, so the browser makes one request.
//! `web/build.mjs` writes it. All numbers are little-endian u32 values:
//! the magic `RSB1`, the file count, then for each file its path length, its
//! byte length, the UTF-8 path, and the bytes.

use std::collections::HashMap;

const MAGIC: &[u8; 4] = b"RSB1";

/// The files of a bundle by path.
pub fn read(bytes: &[u8]) -> Result<HashMap<&str, &[u8]>, String> {
    let mut rest = bytes;
    let mut take = |length: usize| -> Result<&[u8], String> {
        let (part, after) = rest.split_at_checked(length).ok_or("The file bundle is incomplete")?;
        rest = after;

        Ok(part)
    };

    if take(4)? != MAGIC {
        return Err("Not a file bundle".into());
    }

    let count = number(take(4)?);
    let mut files = HashMap::new();

    for _ in 0..count {
        let path_length = number(take(4)?);
        let length = number(take(4)?);
        let path = std::str::from_utf8(take(path_length)?).map_err(|_| "A bundle path is not UTF-8")?;
        files.insert(path, take(length)?);
    }

    Ok(files)
}

fn number(bytes: &[u8]) -> usize {
    bytes.iter().rev().fold(0, |value, byte| (value << 8) | usize::from(*byte))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bundle_gives_its_files_and_a_cut_bundle_fails() {
        let mut bytes = b"RSB1\x02\0\0\0".to_vec();

        for (path, data) in [("a/b.png", &b"xyz"[..]), ("empty", b"")] {
            bytes.extend((path.len() as u32).to_le_bytes());
            bytes.extend((data.len() as u32).to_le_bytes());
            bytes.extend(path.as_bytes());
            bytes.extend(data);
        }

        let files = read(&bytes).unwrap();
        assert_eq!(files["a/b.png"], b"xyz");
        assert_eq!(files["empty"], b"");
        assert!(read(&bytes[..bytes.len() - 6]).is_err());
        assert!(read(b"PNG").is_err());
    }
}

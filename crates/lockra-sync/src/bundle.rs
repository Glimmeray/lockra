//! The manual sync file: a space's objects in one container the user carries to another device.
//!
//! The container is not encrypted as a whole: every object in it is a sealed snapshot (the header
//! says the space and device tag, the payload and metadata are ciphertext), exactly as a bucket or
//! a folder would hold them. What it adds is one SHA-256 over everything, so a truncated or altered
//! file is refused before any object is opened. Only encoding, decoding and their limits live here;
//! the file itself is lockra-remote's `FileStore`.

use std::collections::BTreeMap;

use sha2::{Digest as _, Sha256};

use crate::MAX_OBJECT_BYTES;
use crate::SyncError;

/// The first bytes of every manual sync file.
const MAGIC: &[u8; 8] = b"LKSSYNC1";
/// The format this version writes and reads.
const FORMAT: u32 = 1;
/// The most objects a bundle holds (far above the devices a person has).
pub const MAX_BUNDLE_OBJECTS: usize = 256;
/// The most a bundle holds in all, header and digest included.
pub const MAX_BUNDLE_BYTES: u64 = 64 * 1024 * 1024;
/// The longest object path kept.
pub const MAX_PATH_BYTES: usize = 512;

/// `objects` as a manual sync file.
pub fn encode(objects: &BTreeMap<String, Vec<u8>>) -> Result<Vec<u8>, SyncError> {
    if objects.len() > MAX_BUNDLE_OBJECTS {
        return Err(SyncError::Corrupted);
    }
    let mut out = Vec::with_capacity(64 * 1024);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&FORMAT.to_le_bytes());
    let count = u32::try_from(objects.len()).map_err(|_| SyncError::Corrupted)?;
    out.extend_from_slice(&count.to_le_bytes());
    for (path, data) in objects {
        check_path(path)?;
        if data.len() as u64 > MAX_OBJECT_BYTES {
            return Err(SyncError::TooLarge(data.len() as u64));
        }
        let path_len = u16::try_from(path.len()).map_err(|_| SyncError::Corrupted)?;
        out.extend_from_slice(&path_len.to_le_bytes());
        out.extend_from_slice(path.as_bytes());
        let data_len = u32::try_from(data.len()).map_err(|_| SyncError::Corrupted)?;
        out.extend_from_slice(&data_len.to_le_bytes());
        out.extend_from_slice(data);
    }
    if out.len() as u64 + 32 > MAX_BUNDLE_BYTES {
        return Err(SyncError::TooLarge(out.len() as u64 + 32));
    }
    let digest = Sha256::digest(&out);
    out.extend_from_slice(&digest);
    Ok(out)
}

/// The objects of a manual sync file, after the size, the framing and the digest are checked.
pub fn decode(bytes: &[u8]) -> Result<BTreeMap<String, Vec<u8>>, SyncError> {
    if bytes.len() as u64 > MAX_BUNDLE_BYTES {
        return Err(SyncError::TooLarge(bytes.len() as u64));
    }
    let (body, digest) = bytes.split_at_checked(bytes.len().checked_sub(32).ok_or(SyncError::Corrupted)?).ok_or(SyncError::Corrupted)?;
    if Sha256::digest(body).as_slice() != digest {
        return Err(SyncError::Corrupted);
    }
    let mut rest = body;
    if take(&mut rest, MAGIC.len())? != MAGIC {
        return Err(SyncError::NotLockra);
    }
    let format = u32::from_le_bytes(take(&mut rest, 4)?.try_into().map_err(|_| SyncError::Corrupted)?);
    if format != FORMAT {
        return Err(SyncError::Unsupported(format));
    }
    let count = u32::from_le_bytes(take(&mut rest, 4)?.try_into().map_err(|_| SyncError::Corrupted)?);
    let count = usize::try_from(count).map_err(|_| SyncError::Corrupted)?;
    if count > MAX_BUNDLE_OBJECTS {
        return Err(SyncError::Corrupted);
    }
    let mut objects = BTreeMap::new();
    for _ in 0..count {
        let path_len = usize::from(u16::from_le_bytes(take(&mut rest, 2)?.try_into().map_err(|_| SyncError::Corrupted)?));
        let path = std::str::from_utf8(take(&mut rest, path_len)?).map_err(|_| SyncError::Corrupted)?.to_owned();
        check_path(&path)?;
        let data_len =
            usize::try_from(u32::from_le_bytes(take(&mut rest, 4)?.try_into().map_err(|_| SyncError::Corrupted)?)).map_err(|_| SyncError::Corrupted)?;
        if data_len as u64 > MAX_OBJECT_BYTES {
            return Err(SyncError::TooLarge(data_len as u64));
        }
        let data = take(&mut rest, data_len)?.to_vec();
        if objects.insert(path, data).is_some() {
            return Err(SyncError::Corrupted);
        }
    }
    if !rest.is_empty() {
        return Err(SyncError::Corrupted);
    }
    Ok(objects)
}

/// `path` is one a space writes: relative, no empty, `.` or `..` segment, printable ASCII.
fn check_path(path: &str) -> Result<(), SyncError> {
    if path.is_empty() || path.len() > MAX_PATH_BYTES || path.starts_with('/') || path.as_bytes().contains(&b'\\') {
        return Err(SyncError::Corrupted);
    }
    for segment in path.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." || !segment.bytes().all(|b| b.is_ascii_graphic() && b != b'/') {
            return Err(SyncError::Corrupted);
        }
    }
    Ok(())
}

fn take<'a>(rest: &mut &'a [u8], len: usize) -> Result<&'a [u8], SyncError> {
    if rest.len() < len {
        return Err(SyncError::Corrupted);
    }
    let (head, tail) = rest.split_at(len);
    *rest = tail;
    Ok(head)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn objects() -> BTreeMap<String, Vec<u8>> {
        BTreeMap::from([
            ("lockra-sync-v1/0d1c/devices/aaaa.lks".to_owned(), b"one".to_vec()),
            ("lockra-sync-v1/0d1c/devices/bbbb.lks".to_owned(), b"two".to_vec()),
        ])
    }

    #[test]
    fn a_bundle_round_trips_in_path_order() {
        let bundle = encode(&objects()).unwrap();
        assert_eq!(&bundle[..8], MAGIC);
        assert_eq!(decode(&bundle).unwrap(), objects());
        assert!(matches!(decode(b"not a bundle"), Err(SyncError::Corrupted)));
    }

    #[test]
    fn altered_truncated_or_foreign_bytes_are_refused() {
        let mut bundle = encode(&objects()).unwrap();
        let last = bundle.len() - 1;
        bundle[last] ^= 1;
        assert_eq!(decode(&bundle), Err(SyncError::Corrupted));
        let bundle = encode(&objects()).unwrap();
        assert_eq!(decode(&bundle[..bundle.len() - 1]), Err(SyncError::Corrupted));
        assert_eq!(decode(&[]), Err(SyncError::Corrupted));
        let mut magic = bundle.clone();
        magic[0] = b'X';
        assert_eq!(decode(&magic), Err(SyncError::Corrupted), "the digest covers the magic");
    }

    #[test]
    fn paths_are_those_of_a_space_only() {
        for bad in ["/abs", "../up", "a//b", "a/./b", "a\\b", "a/../b", ""] {
            let mut map = BTreeMap::new();
            map.insert(bad.to_owned(), b"x".to_vec());
            assert_eq!(encode(&map), Err(SyncError::Corrupted), "{bad}");
        }
        // A digest-correct file with a bad path is refused on reading.
        let mut body = Vec::new();
        body.extend_from_slice(MAGIC);
        body.extend_from_slice(&FORMAT.to_le_bytes());
        body.extend_from_slice(&1u32.to_le_bytes());
        body.extend_from_slice(&4u16.to_le_bytes());
        body.extend_from_slice(b"../x");
        body.extend_from_slice(&1u32.to_le_bytes());
        body.push(b'x');
        body.extend_from_slice(&Sha256::digest(&body));
        assert_eq!(decode(&body), Err(SyncError::Corrupted));
    }

    #[test]
    fn a_bundle_is_bounded() {
        let mut map = BTreeMap::new();
        for n in 0..=MAX_BUNDLE_OBJECTS {
            map.insert(format!("lockra-sync-v1/d/devices/{n:04}.lks"), Vec::new());
        }
        assert_eq!(encode(&map), Err(SyncError::Corrupted));
        let mut map = BTreeMap::new();
        map.insert("lockra-sync-v1/d/devices/a.lks".to_owned(), vec![0; MAX_OBJECT_BYTES as usize + 1]);
        assert!(matches!(encode(&map), Err(SyncError::TooLarge(_))));
        assert!(matches!(decode(&vec![0; MAX_BUNDLE_BYTES as usize + 1]), Err(SyncError::TooLarge(_))));
    }
}

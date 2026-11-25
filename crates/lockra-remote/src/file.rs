//! A sync space in one manual file: the snapshot objects in a `.lockrasync` bundle the user
//! exports and imports between devices. The file is ordinary storage as far as the engine is
//! concerned; it is rewritten as a whole on each write, atomically, and its digest catches a
//! truncated or altered file before a snapshot is opened.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use data_encoding::HEXLOWER;
use lockra_sync::{MAX_OBJECT_BYTES, ObjectMeta, PutCondition, RemoteFuture, RemoteStore, SyncError, decode_bundle, encode_bundle};
use parking_lot::Mutex;
use sha2::{Digest as _, Sha256};

/// The file's extension, as the interface names an exported one.
pub const EXTENSION: &str = "lockrasync";

/// A space's manual sync file.
#[derive(Debug, Clone)]
pub struct FileStore {
    path: PathBuf,
    lock: Arc<Mutex<()>>,
    temp: Arc<AtomicU64>,
}

impl FileStore {
    /// The store at `path`; the file may not exist yet.
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into(), lock: Arc::new(Mutex::new(())), temp: Arc::new(AtomicU64::new(0)) }
    }

    /// The file this store keeps.
    pub fn path(&self) -> &Path {
        &self.path
    }

    fn objects(&self) -> Result<BTreeMap<String, Vec<u8>>, SyncError> {
        match std::fs::read(&self.path) {
            Ok(bytes) => decode_bundle(&bytes),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(error) if error.kind() == io::ErrorKind::PermissionDenied => Err(SyncError::Denied),
            Err(error) => Err(SyncError::Storage(error.to_string())),
        }
    }

    fn write(&self, objects: &BTreeMap<String, Vec<u8>>) -> Result<(), SyncError> {
        let bytes = encode_bundle(objects)?;
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| match error.kind() {
                io::ErrorKind::PermissionDenied => SyncError::Denied,
                _ => SyncError::Storage(error.to_string()),
            })?;
        }
        let suffix = self.temp.fetch_add(1, Ordering::Relaxed);
        let temporary = self.path.with_extension(format!("{EXTENSION}.tmp-{}-{suffix}", std::process::id()));
        std::fs::write(&temporary, &bytes).map_err(failed)?;
        match std::fs::rename(&temporary, &self.path) {
            Ok(()) => Ok(()),
            Err(error) => {
                let _ = std::fs::remove_file(&temporary);
                Err(failed(error))
            }
        }
    }

    async fn blocking<T: Send + 'static>(&self, work: impl FnOnce(&Self) -> Result<T, SyncError> + Send + 'static) -> Result<T, SyncError> {
        let store = self.clone();
        tokio::task::spawn_blocking(move || {
            let _one = store.lock.lock();
            work(&store)
        })
        .await
        .map_err(|_| SyncError::Interrupted)?
    }
}

fn failed(error: io::Error) -> SyncError {
    match error.kind() {
        io::ErrorKind::PermissionDenied => SyncError::Denied,
        _ => SyncError::Storage(error.to_string()),
    }
}

fn etag(bytes: &[u8]) -> String {
    HEXLOWER.encode(&Sha256::digest(bytes))
}

impl RemoteStore for FileStore {
    fn conditional_puts(&self) -> bool {
        true
    }

    fn list<'a>(&'a self, dir: &'a str) -> RemoteFuture<'a, Vec<ObjectMeta>> {
        let store = self.clone();
        let dir = dir.to_owned();
        Box::pin(async move {
            store
                .blocking(move |store| {
                    let mut found = Vec::new();
                    for (path, bytes) in store.objects()? {
                        let Some(name) = path.strip_prefix(&dir) else { continue };
                        if !name.is_empty() && !name.contains('/') {
                            found.push(ObjectMeta { name: name.to_owned(), etag: Some(etag(&bytes)), size: bytes.len() as u64 });
                        }
                    }
                    Ok(found)
                })
                .await
        })
    }

    fn get<'a>(&'a self, path: &'a str) -> RemoteFuture<'a, Option<(Vec<u8>, Option<String>)>> {
        let store = self.clone();
        let path = path.to_owned();
        Box::pin(async move {
            store
                .blocking(move |store| {
                    let objects = store.objects()?;
                    Ok(objects.get(&path).map(|bytes| {
                        let tag = if bytes.len() as u64 > MAX_OBJECT_BYTES { None } else { Some(etag(bytes)) };
                        (bytes.clone(), tag)
                    }))
                })
                .await
        })
    }

    fn put<'a>(&'a self, path: &'a str, bytes: Vec<u8>, condition: PutCondition) -> RemoteFuture<'a, Option<String>> {
        let store = self.clone();
        let path = path.to_owned();
        Box::pin(async move {
            store
                .blocking(move |store| {
                    let mut objects = store.objects()?;
                    let current = objects.get(&path);
                    match condition {
                        PutCondition::Always => {}
                        PutCondition::IfAbsent if current.is_some() => return Err(SyncError::Conflict),
                        PutCondition::IfMatch(wanted) if current.map(|bytes| etag(bytes)).as_deref() != Some(wanted.as_str()) => {
                            return Err(SyncError::Conflict);
                        }
                        PutCondition::IfAbsent | PutCondition::IfMatch(_) => {}
                    }
                    let tag = etag(&bytes);
                    objects.insert(path, bytes);
                    store.write(&objects)?;
                    Ok(Some(tag))
                })
                .await
        })
    }

    fn delete<'a>(&'a self, path: &'a str) -> RemoteFuture<'a, ()> {
        let store = self.clone();
        let path = path.to_owned();
        Box::pin(async move {
            store
                .blocking(move |store| {
                    let mut objects = store.objects()?;
                    if objects.remove(&path).is_some() {
                        store.write(&objects)?;
                    }
                    Ok(())
                })
                .await
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn space() -> (tempfile::TempDir, FileStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = FileStore::new(dir.path().join("space.lockrasync"));
        (dir, store)
    }

    #[tokio::test]
    async fn a_missing_file_is_an_empty_space_until_the_first_write() {
        let (_dir, store) = space();
        assert!(store.list("lockra-sync-v1/x/devices/").await.unwrap().is_empty());
        assert!(store.get("lockra-sync-v1/x/devices/a.lks").await.unwrap().is_none());
        store.put("lockra-sync-v1/x/devices/a.lks", b"one".to_vec(), PutCondition::IfAbsent).await.unwrap();
        assert_eq!(store.get("lockra-sync-v1/x/devices/a.lks").await.unwrap().map(|(bytes, _)| bytes), Some(b"one".to_vec()));
        assert_eq!(store.list("lockra-sync-v1/x/devices/").await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn conditions_are_honoured_and_etags_are_the_digest() {
        let (_dir, store) = space();
        let path = "lockra-sync-v1/x/devices/a.lks";
        let tag = store.put(path, b"one".to_vec(), PutCondition::IfAbsent).await.unwrap().unwrap();
        assert_eq!(tag, etag(b"one"));
        assert_eq!(store.put(path, b"two".to_vec(), PutCondition::IfAbsent).await, Err(SyncError::Conflict));
        assert_eq!(store.put(path, b"two".to_vec(), PutCondition::IfMatch("\"other\"".into())).await, Err(SyncError::Conflict));
        assert!(store.put(path, b"two".to_vec(), PutCondition::IfMatch(tag)).await.unwrap().is_some());
    }

    #[tokio::test]
    async fn an_altered_file_is_refused() {
        let (dir, store) = space();
        store.put("lockra-sync-v1/x/devices/a.lks", b"one".to_vec(), PutCondition::Always).await.unwrap();
        let mut bytes = std::fs::read(dir.path().join("space.lockrasync")).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 1;
        std::fs::write(store.path(), bytes).unwrap();
        assert_eq!(store.list("lockra-sync-v1/x/devices/").await, Err(SyncError::Corrupted));
    }

    #[tokio::test]
    async fn a_file_is_rewritten_whole() {
        let (_dir, store) = space();
        store.put("lockra-sync-v1/x/devices/a.lks", b"one".to_vec(), PutCondition::Always).await.unwrap();
        store.put("lockra-sync-v1/x/devices/b.lks", b"two".to_vec(), PutCondition::Always).await.unwrap();
        store.delete("lockra-sync-v1/x/devices/a.lks").await.unwrap();
        let names: Vec<String> = store.list("lockra-sync-v1/x/devices/").await.unwrap().into_iter().map(|m| m.name).collect();
        assert_eq!(names, ["b.lks"]);
    }
}

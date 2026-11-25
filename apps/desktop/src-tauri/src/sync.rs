//! The sync storage: lockra-remote, over HTTPS (S3-compatible object storage, through OpenDAL; a
//! Lockra relay, waited on for the other devices' changes) or in a folder of this computer that a
//! cloud drive keeps in sync, watched for the files the drive brings. A manual sync file is the
//! core's own (no transport). The core opens it only for a space the user set up.

use std::sync::Arc;

use lockra_core::StorageConfig;
use lockra_core::ports::{RemoteStore, SpaceAccess, StorageChanged, StorageWatch, SyncError, SyncTransport};

/// lockra-remote's storages.
#[derive(Debug, Default, Clone, Copy)]
pub struct Storages;

impl SyncTransport for Storages {
    fn open(&self, config: &StorageConfig, access: &SpaceAccess) -> Result<Arc<dyn RemoteStore>, SyncError> {
        lockra_remote::open(config, access)
    }

    fn watch(&self, config: &StorageConfig, access: &SpaceAccess, dir: &str, changed: StorageChanged) -> Option<StorageWatch> {
        match lockra_remote::watch(config, access, dir, changed) {
            Ok(watch) => watch.map(|watch| Box::new(watch) as StorageWatch),
            Err(error) => {
                tracing::debug!(%error, "the sync storage is not watched; the runs look at it at their intervals");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use zeroize::Zeroizing;

    use super::*;

    #[test]
    fn a_storage_opens_without_contacting_it_and_plain_http_elsewhere_is_refused() {
        let access = SpaceAccess::of(&lockra_sync::SyncKey::generate().unwrap());
        let s3 = |endpoint: &str| StorageConfig::S3 {
            endpoint: endpoint.into(),
            region: "us-east-1".into(),
            bucket: "lockra".into(),
            prefix: String::new(),
            access_key_id: "AKIAEXAMPLE".into(),
            secret_access_key: Zeroizing::new("secret".into()),
            path_style: false,
        };
        assert!(matches!(Storages.open(&s3("https://s3.example.com"), &access), Ok(storage) if storage.conditional_puts()), "S3 opens, and holds conditions");
        assert!(Storages.open(&s3("http://192.168.1.2"), &access).is_err());
        let folder = tempfile::tempdir().unwrap();
        assert!(
            matches!(Storages.open(&StorageConfig::Folder { path: folder.path().into() }, &access), Ok(storage) if !storage.conditional_puts()),
            "a cloud drive's folder opens, and writes without conditions"
        );
        assert!(Storages.open(&StorageConfig::Folder { path: "relative".into() }, &access).is_err());
        let relay = StorageConfig::relay("https://relay.example.com");
        assert!(matches!(Storages.open(&relay, &access), Ok(storage) if storage.conditional_puts()), "a relay opens, and holds conditions");
        assert!(Storages.open(&StorageConfig::relay("http://relay.example.com"), &access).is_err());
        // Nothing to watch on an object store.
        assert!(Storages.watch(&s3("https://s3.example.com"), &access, "x/", Box::new(|| {})).is_none());
    }
}

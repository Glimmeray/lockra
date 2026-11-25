//! Android's Tauri-free host: one owned runtime per NativeCore instance. Directories
//! come only from Android Context's private files directory, never from web commands.
//! stop cancels asynchronous work without waiting on the UI thread (clipboard calls
//! may already be waiting for that thread). In-flight blocking work can finish, but
//! cannot deliver to a stopped receiver. No pointer or runtime handle crosses JNI.

use std::path::PathBuf;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use lockra_core::ports::{
    Clipboard, NoBiometrics, NoSecretStore, NoUpdater, PortError, RemoteStore, SpaceAccess, StorageChanged, StorageWatch, SyncError, SyncTransport, SystemClock,
};
use lockra_core::ui::{Features, Platform, UiEvent};
use lockra_core::{Core, CoreConfig, ErrorCode, KdfCost, Ports, StorageConfig};
use parking_lot::Mutex;
use serde_json::{Value, json};
use tokio::runtime::{Builder, Runtime};
use zeroize::Zeroizing;

#[allow(unsafe_code)]
mod jni_host;

pub(crate) trait Receiver: Clipboard {
    fn deliver(&self, message: &str) -> Result<(), PortError>;
}

struct Remote;
impl SyncTransport for Remote {
    fn open(&self, config: &StorageConfig, access: &SpaceAccess) -> Result<Arc<dyn RemoteStore>, SyncError> {
        lockra_remote::open(config, access)
    }
    fn watch(&self, config: &StorageConfig, access: &SpaceAccess, dir: &str, changed: StorageChanged) -> Option<StorageWatch> {
        if !config.is_relay() {
            return None;
        }
        match lockra_remote::watch(config, access, dir, changed) {
            Ok(watch) => watch.map(|watch| Box::new(watch) as StorageWatch),
            Err(error) => {
                tracing::debug!(%error, "relay watch unavailable; scheduled sync remains active");
                None
            }
        }
    }
}

pub(crate) struct Session {
    core: Core,
    runtime: Mutex<Option<Runtime>>,
    active: Arc<AtomicBool>,
    receiver: Arc<dyn Receiver>,
}

impl Session {
    pub(crate) fn start(data_dir: PathBuf, config_dir: PathBuf, version: String, receiver: Arc<dyn Receiver>, kdf: KdfCost) -> Result<Self, String> {
        // Context supplies absolute app-private paths. Relative paths must never put a
        // vault in the process working directory. Do not accept paths over dispatch.
        if !data_dir.is_absolute() || !config_dir.is_absolute() {
            return Err("invalid_parameters".into());
        }
        private_dir(&data_dir).and_then(|()| private_dir(&config_dir)).map_err(|_| "io_failed".to_owned())?;
        let runtime = Builder::new_multi_thread().enable_all().thread_name("lockra-core").build().map_err(|_| "internal".to_owned())?;
        let config = CoreConfig { data_dir, config_dir, app_version: version, kdf, platform: Platform::Android, features: Features::default() };
        let ports = Ports {
            secrets: Arc::new(NoSecretStore),
            clipboard: receiver.clone(),
            clock: Arc::new(SystemClock),
            biometrics: Arc::new(NoBiometrics),
            updater: Arc::new(NoUpdater),
            sync: Arc::new(Remote),
        };
        let core = {
            let _entered = runtime.enter();
            Core::start(config, ports)
        };
        let mut events = core.subscribe();
        let active = Arc::new(AtomicBool::new(true));
        {
            let (active, receiver, core) = (Arc::clone(&active), Arc::clone(&receiver), core.clone());
            runtime.spawn(async move {
                loop {
                    let event = match events.recv().await {
                        Ok(event) => event,
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => UiEvent::State { state: Box::new(core.state()) },
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                    };
                    send(&active, receiver.as_ref(), json!({"type": "event", "value": event}));
                }
            });
        }
        let session = Self { core, runtime: Mutex::new(Some(runtime)), active, receiver };
        Ok(session)
    }

    pub(crate) fn dispatch(&self, id: String, command: String) {
        let runtime = self.runtime.lock();
        let Some(runtime) = runtime.as_ref() else {
            return;
        };
        let core = self.core.clone();
        let active = self.active.clone();
        let receiver = self.receiver.clone();
        runtime.spawn(async move {
            let result = match serde_json::from_str::<lockra_bridge::UiCommand>(&command) {
                Ok(command) => lockra_bridge::dispatch(&core, command).await,
                Err(_) => Err(ErrorCode::InvalidParameters.into()),
            };
            let response = match result {
                Ok(value) => json!({"type": "response", "id": id, "ok": true, "value": value}),
                Err(error) => json!({"type": "response", "id": id, "ok": false, "error": {"code": error.code}}),
            };
            send(&active, receiver.as_ref(), response);
        });
    }

    pub(crate) fn stop(&self) {
        self.active.store(false, Ordering::Release);
        if let Some(runtime) = self.runtime.lock().take() {
            runtime.shutdown_background();
        }
    }

    /// The manual sync file the picker chose: its bytes wait for the next setup, join or move.
    pub(crate) fn choose_file(&self, name: String, bytes: Zeroizing<Vec<u8>>) -> Result<(), String> {
        self.core.sync_choose_file_bytes(name, bytes).map_err(|error| code(error.code))
    }

    /// The space's snapshots as a manual sync file, for the save picker.
    pub(crate) fn export_file(&self) -> Result<Zeroizing<Vec<u8>>, String> {
        let runtime = self.runtime.lock();
        let runtime = runtime.as_ref().ok_or("not_started")?;
        runtime.block_on(self.core.sync_export_bytes()).map_err(|error| code(error.code))
    }

    /// Fold the picked manual sync file into this device.
    pub(crate) fn import_file(&self, name: String, bytes: Zeroizing<Vec<u8>>) -> Result<(), String> {
        let runtime = self.runtime.lock();
        let runtime = runtime.as_ref().ok_or("not_started")?;
        runtime.block_on(self.core.sync_import_bytes(name, bytes)).map_err(|error| code(error.code))
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        self.stop();
    }
}

fn send(active: &AtomicBool, receiver: &dyn Receiver, value: Value) {
    if active.load(Ordering::Acquire)
        && let Err(error) = receiver.deliver(&value.to_string())
    {
        tracing::warn!(%error, "native callback failed");
    }
}

/// A failure's stable code, as the webview's dictionaries name it.
fn code(code: ErrorCode) -> String {
    serde_json::to_value(code).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_else(|| "internal".into())
}

fn private_dir(path: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;

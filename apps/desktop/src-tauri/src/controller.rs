//! Runtime-independent desktop host control around the platform-free core.
//!
//! Tauri and Electron own their transport and native UI separately; this type owns the shared
//! Core lifecycle and bridge semantics so neither frontend has to recreate them.

use std::sync::Arc;

use lockra_bridge::{UiCommand, dispatch};
use lockra_core::ports::CodeSink;
use lockra_core::ui::{UiEvent, UiState};
use lockra_core::{Core, CoreConfig, CoreError, Ports};
use serde_json::Value;
use tokio::sync::broadcast;

/// The shared desktop host state used by Tauri and non-Tauri transports.
#[derive(Clone)]
pub struct DesktopController {
    core: Core,
    browser: Arc<crate::browser::service::BrowserService>,
}

impl DesktopController {
    /// Start the core. The caller must invoke this inside a Tokio runtime because the core starts
    /// its scheduler during construction.
    pub fn start(config: CoreConfig, ports: Ports) -> Self {
        let browser = crate::browser::service::BrowserService::new(crate::browser::socket::place(&config.data_dir, &config.config_dir));
        Self { core: Core::start(config, ports), browser }
    }

    /// Wrap an already-started core, useful for a shell that owns runtime setup itself.
    pub fn from_core(core: Core) -> Self {
        let browser = crate::browser::service::BrowserService::new(std::path::PathBuf::from(".lockra-browser"));
        Self { core, browser }
    }

    /// The core handle for native operations that are not bridge commands.
    pub fn core(&self) -> &Core {
        &self.core
    }

    /// Dispatch one typed UI command and apply no transport-specific policy.
    pub async fn dispatch(&self, command: UiCommand) -> Result<Value, CoreError> {
        dispatch(&self.core, command).await
    }

    /// Subscribe to ordered state and notice events.
    pub fn subscribe(&self) -> broadcast::Receiver<UiEvent> {
        self.core.subscribe()
    }

    /// Current state for a newly connected frontend.
    pub fn state(&self) -> UiState {
        self.core.state()
    }

    /// Replace the active OTP code stream.
    pub fn subscribe_codes(&self, sink: Arc<dyn CodeSink>) {
        self.core.subscribe_codes(sink);
    }

    /// Stop the active OTP code stream.
    pub fn unsubscribe_codes(&self) {
        self.core.unsubscribe_codes();
    }
    pub async fn browser_enable(&self, browsers: Vec<String>) -> Result<Vec<crate::browser::manifest::BrowserStatus>, CoreError> {
        self.browser.enable_core(&self.core, browsers).await
    }
    pub async fn browser_disable(&self) -> Result<Vec<crate::browser::manifest::BrowserStatus>, CoreError> {
        self.browser.disable_core(&self.core).await
    }
    pub async fn browser_status(&self) -> Result<Vec<crate::browser::manifest::BrowserStatus>, CoreError> {
        self.browser.statuses_core(&self.core).await
    }

    /// The extension's folder, its path, revealing it, and its self-install package.
    pub async fn browser_extension(&self) -> Result<Option<crate::browser::extension::ExtensionFolder>, CoreError> {
        self.browser.extension_core(&self.core).await
    }
    pub async fn browser_extension_path(&self) -> Result<String, CoreError> {
        self.browser.extension_path(&self.core).await
    }
    pub async fn browser_extension_reveal(&self) -> Result<bool, CoreError> {
        self.browser.extension_reveal(&self.core).await
    }
    pub async fn browser_extension_download(&self) -> Result<Option<String>, CoreError> {
        let version = self.state().app_version;
        self.browser.extension_download(&self.core, &version).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lockra_core::KdfCost;
    use lockra_core::fakes::{FakeBiometrics, FakeClipboard, FakeTransport, FakeUpdater};
    use lockra_core::ports::MemorySecretStore;
    use lockra_core::ui::{Features, Phase, Platform};
    use tempfile::tempdir;
    use zeroize::Zeroizing;

    #[tokio::test]
    async fn dispatches_commands_and_exposes_current_state() {
        let dir = tempdir().unwrap();
        let controller = DesktopController::start(
            CoreConfig {
                data_dir: dir.path().join("data"),
                config_dir: dir.path().join("config"),
                app_version: "test".into(),
                kdf: KdfCost::FAST_INSECURE,
                platform: Platform::Windows,
                features: Features::default(),
            },
            Ports {
                secrets: Arc::new(MemorySecretStore::default()),
                clipboard: Arc::new(FakeClipboard::default()),
                clock: Arc::new(lockra_core::ports::SystemClock),
                updater: Arc::new(FakeUpdater::default()),
                sync: Arc::new(FakeTransport::default()),
                biometrics: Arc::new(FakeBiometrics::default()),
            },
        );

        assert_eq!(controller.state().phase, Phase::NoVault);
        controller.dispatch(UiCommand::VaultCreate { password: Zeroizing::new("correct horse battery".into()) }).await.unwrap();
        assert_eq!(controller.state().phase, Phase::Unlocked);
    }
}

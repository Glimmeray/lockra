//! Line-delimited JSON host for the Electron desktop shell.
//!
//! Stdout is reserved for protocol frames. Diagnostics go to stderr.

use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

use lockra_bridge::UiCommand;
use lockra_core::ports::{CodeSink, PortError};
use lockra_core::ui::CodesFrame;
use lockra_desktop_lib::start_host_controller;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::{Mutex, broadcast};

#[derive(Debug, Deserialize)]
struct Request {
    id: Value,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    command: Option<UiCommand>,
    #[serde(default)]
    native_command: Option<String>,
    #[serde(default)]
    args: Option<Value>,
}
struct FrameSink(broadcast::Sender<CodesFrame>);

impl CodeSink for FrameSink {
    fn send(&self, frame: &CodesFrame) -> Result<(), PortError> {
        self.0.send(frame.clone()).map(|_| ()).map_err(|error| PortError(error.to_string()))
    }
}

async fn frame(value: &Value, output: &Arc<Mutex<std::io::Stdout>>) {
    let mut output = output.lock().await;
    let _ = writeln!(output, "{}", value);
    let _ = output.flush();
}
async fn native(controller: &lockra_desktop_lib::DesktopController, command: &str, args: Option<Value>) -> Result<Value, lockra_core::CoreError> {
    let args = args.unwrap_or(Value::Null);
    match command {
        "sync_pick_folder" | "backup_pick_dir" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            match command {
                "sync_pick_folder" => controller.core().sync_choose_folder(&path)?,
                _ => controller.core().set_auto_backup_dir(&path)?,
            }
            Ok(Value::String(path.display().to_string()))
        }
        "sync_pick_file" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            Ok(Value::String(controller.core().sync_choose_file(path).await?))
        }
        "sync_export_file" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            Ok(Value::String(controller.core().sync_export_file(path).await?))
        }
        "sync_import_file" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            controller.core().sync_import_file(path).await?;
            Ok(Value::Bool(true))
        }
        "import_pick_files" => {
            let paths = args
                .get("paths")
                .and_then(Value::as_array)
                .ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?
                .iter()
                .filter_map(Value::as_str)
                .map(PathBuf::from)
                .collect();
            controller.core().import_files(paths).await?;
            Ok(Value::Bool(true))
        }
        "import_pick_key_file" => {
            controller.core().import_awaits_key_file()?;
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            controller.core().import_key_file_from(path).await?;
            Ok(Value::Bool(true))
        }
        "restore_pick" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            controller.core().restore_open(path).await?;
            Ok(Value::Bool(true))
        }
        "backup_save" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let separate = args.get("separate_password").and_then(Value::as_str).map(|value| zeroize::Zeroizing::new(value.to_owned()));
            Ok(Value::String(controller.core().backup_to(path, separate).await?))
        }
        "sync_key_save" => {
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let template = args.get("template").and_then(Value::as_str).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let password = args.get("password").and_then(Value::as_str).map(|value| zeroize::Zeroizing::new(value.to_owned()));
            let reason = args.get("reason").and_then(Value::as_str).map(str::to_owned);
            controller.core().sync_key_save(password, reason, template, path).await?;
            Ok(Value::Bool(true))
        }
        "export_items_file" => {
            let ids = args
                .get("ids")
                .and_then(Value::as_array)
                .ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?
                .iter()
                .filter_map(Value::as_str)
                .map(uuid::Uuid::parse_str)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let format: lockra_core::ItemsFormat =
                serde_json::from_value(args.get("format").cloned().ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?)
                    .map_err(|_| lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let password = args.get("password").and_then(Value::as_str).map(|value| zeroize::Zeroizing::new(value.to_owned()));
            let reason = args.get("reason").and_then(Value::as_str).map(str::to_owned);
            let acknowledged = args.get("acknowledged").and_then(Value::as_bool).unwrap_or(false);
            let kdbx_password = args.get("kdbx_password").and_then(Value::as_str).map(|value| zeroize::Zeroizing::new(value.to_owned()));
            let file = controller.core().export_items(&ids, format, password, reason, acknowledged, kdbx_password).await?;
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            Ok(Value::String(controller.core().export_items_write(file, path).await?))
        }
        "browser_enable" => {
            let browsers = args
                .get("browsers")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default()
                .into_iter()
                .filter_map(|value| value.as_str().map(str::to_owned))
                .collect();
            Ok(serde_json::to_value(controller.browser_enable(browsers).await?).unwrap())
        }
        "browser_disable" => Ok(serde_json::to_value(controller.browser_disable().await?).unwrap()),
        "browser_status" => Ok(serde_json::to_value(controller.browser_status().await?).unwrap()),
        "browser_extension" => Ok(serde_json::to_value(controller.browser_extension().await?).unwrap()),
        "browser_extension_path" => Ok(Value::String(controller.browser_extension_path().await?)),
        "browser_extension_reveal" => Ok(Value::Bool(controller.browser_extension_reveal().await?)),
        "browser_extension_download" => Ok(serde_json::to_value(controller.browser_extension_download().await?).unwrap()),
        "export_otpauth_file" => {
            let ids = args
                .get("entry_ids")
                .and_then(Value::as_array)
                .ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?
                .iter()
                .filter_map(Value::as_str)
                .map(uuid::Uuid::parse_str)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|_| lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            let password = args
                .get("password")
                .and_then(Value::as_str)
                .map(|value| zeroize::Zeroizing::new(value.to_owned()))
                .ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::WrongPassword))?;
            let path = args.get("path").and_then(Value::as_str).map(PathBuf::from).ok_or(lockra_core::CoreError::from(lockra_core::ErrorCode::Internal))?;
            Ok(Value::String(controller.core().export_otpauth_file(&ids, password, path).await?))
        }
        _ => Err(lockra_core::CoreError::from(lockra_core::ErrorCode::FeatureUnavailable)),
    }
}

fn paths() -> (PathBuf, PathBuf) {
    let data = std::env::var_os("LOCKRA_DATA_DIR")
        .map(PathBuf::from)
        .or_else(|| dirs::data_local_dir().map(|path| path.join("Lockra")))
        .unwrap_or_else(|| PathBuf::from(".lockra"));
    let config =
        std::env::var_os("LOCKRA_CONFIG_DIR").map(PathBuf::from).or_else(|| dirs::config_dir().map(|path| path.join("Lockra"))).unwrap_or_else(|| data.clone());
    (data, config)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (data_dir, config_dir) = paths();
    let output = Arc::new(Mutex::new(std::io::stdout()));
    let metadata: Value = serde_json::from_str(include_str!("../../../../../package.json"))?;
    let version = metadata["version"].as_str().ok_or("root package version missing")?;
    let controller = Arc::new(start_host_controller(data_dir, config_dir, version.to_owned()));
    let (frames, _) = broadcast::channel::<CodesFrame>(32);

    let mut code_frames = frames.subscribe();
    let code_output = Arc::clone(&output);
    tokio::spawn(async move {
        while let Ok(code_frame) = code_frames.recv().await {
            frame(&json!({"type":"code_frame","frame":code_frame}), &code_output).await;
        }
    });

    let mut events = controller.subscribe();

    let event_output = Arc::clone(&output);
    tokio::spawn(async move {
        while let Ok(event) = events.recv().await {
            frame(&json!({"type":"event","event":event}), &event_output).await;
        }
    });

    let stdin = BufReader::new(tokio::io::stdin());
    let mut lines = stdin.lines();
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        let request: Request = match serde_json::from_str(&line) {
            Ok(request) => request,
            Err(error) => {
                frame(&json!({"type":"error","error":error.to_string()}), &output).await;
                continue;
            }
        };
        let id = request.id;
        let result = match request.kind.as_deref() {
            Some("codes_subscribe") => {
                controller.subscribe_codes(Arc::new(FrameSink(frames.clone())));
                Ok(json!(null))
            }
            Some("codes_unsubscribe") => {
                controller.unsubscribe_codes();
                Ok(json!(null))
            }
            Some("dispatch") | None => match request.command {
                Some(UiCommand::AppState) => Ok(serde_json::to_value(controller.state())?),
                Some(command) => controller.dispatch(command).await.map_err(|error| serde_json::to_value(error).unwrap_or_else(|_| json!({"code":"internal"}))),
                None => Err(json!({"code":"internal"})),
            },
            Some("native") => match request.native_command.as_deref() {
                Some(command) => {
                    native(&controller, command, request.args).await.map_err(|error| serde_json::to_value(error).unwrap_or_else(|_| json!({"code":"internal"})))
                }
                None => Err(json!({"code":"internal"})),
            },
            Some(_) => Err(json!({"code":"feature_unavailable"})),
        };
        match result {
            Ok(value) => frame(&json!({"type":"response","id":id,"ok":true,"value":value}), &output).await,
            Err(error) => frame(&json!({"type":"response","id":id,"ok":false,"error":error}), &output).await,
        }
    }
    Ok(())
}

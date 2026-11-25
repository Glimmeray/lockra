#![allow(clippy::unwrap_used, clippy::expect_used)]

use super::*;
use lockra_core::ports::ClipboardImage;
use std::sync::mpsc::{self, Receiver as Messages, Sender};
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

struct TestReceiver {
    messages: Sender<Value>,
    clipboard: Mutex<Option<String>>,
}
impl Receiver for TestReceiver {
    fn deliver(&self, message: &str) -> Result<(), PortError> {
        self.messages.send(serde_json::from_str(message).unwrap()).map_err(|_| PortError("closed".into()))
    }
}
impl Clipboard for TestReceiver {
    fn set_secret_text(&self, text: &str) -> Result<(), PortError> {
        *self.clipboard.lock() = Some(text.into());
        Ok(())
    }
    fn text(&self) -> Result<Option<Zeroizing<String>>, PortError> {
        Ok(self.clipboard.lock().clone().map(Zeroizing::new))
    }
    fn image(&self) -> Result<Option<ClipboardImage>, PortError> {
        Ok(None)
    }
    fn clear_if(&self, expected: &str) -> Result<bool, PortError> {
        let mut text = self.clipboard.lock();
        if text.as_deref() != Some(expected) {
            return Ok(false);
        }
        *text = None;
        Ok(true)
    }
}
fn receiver() -> (Arc<TestReceiver>, Messages<Value>) {
    let (messages, rx) = mpsc::channel();
    (Arc::new(TestReceiver { messages, clipboard: Mutex::new(None) }), rx)
}
fn response(rx: &Messages<Value>, id: &str) -> (Value, Vec<Value>) {
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut events = Vec::new();
    loop {
        let value = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).unwrap();
        if value["type"] == "response" && value["id"] == id {
            return (value, events);
        }
        events.push(value);
    }
}
fn command(session: &Session, rx: &Messages<Value>, id: &str, command: Value) -> Value {
    session.dispatch(id.into(), command.to_string());
    response(rx, id).0
}

#[test]
fn dispatch_uses_real_bridge_errors_and_android_capabilities() {
    let dir = tempfile::tempdir().unwrap();
    let (receiver, rx) = receiver();
    let session = Session::start(dir.path().join("vault"), dir.path().join("settings"), "1.2.3".into(), receiver, KdfCost::FAST_INSECURE).unwrap();
    let state = command(&session, &rx, "state", json!({"command":"app_state"}));
    assert_eq!(state["ok"], true);
    assert_eq!(state["value"]["platform"], "android");
    assert_eq!(state["value"]["phase"], "no_vault");
    assert_eq!(state["value"]["app_version"], "1.2.3");
    assert_eq!(state["value"]["lock"]["device_unlock"]["available"], false);
    session.dispatch("malformed".into(), "{broken".into());
    assert_eq!(response(&rx, "malformed").0, json!({"type":"response", "id":"malformed", "ok":false,"error":{"code":"invalid_parameters"}}));
    let error = command(&session, &rx, "missing", json!({"command":"vault_unlock", "password":"password123"}));
    assert_eq!(error["error"]["code"], "no_vault");
    session.stop();
    session.stop();
    while rx.try_recv().is_ok() {}
    session.dispatch("stopped".into(), "{\"command\":\"app_state\"}".into());
    assert!(rx.recv_timeout(Duration::from_millis(50)).is_err());
}

#[test]
fn login_six_fields_edit_reveal_copy_and_deletion_survive_restart() {
    let dir = tempfile::tempdir().unwrap();
    let (receiver, rx) = receiver();
    let data = dir.path().join("data");
    let config = dir.path().join("config");
    let session = Session::start(data.clone(), config.clone(), "1".into(), receiver.clone(), KdfCost::FAST_INSECURE).unwrap();
    assert_eq!(command(&session, &rx, "create", json!({"command":"vault_create","password":"password123"}))["ok"], true);
    // Platform, account, username, password, email and other information use
    // the same title / 账号 custom field / username / password / email / notes
    // mapping as the phone's login form.
    let original = ["个人平台", "account-001", "alice", "original-login-password", "alice@example.com", "其他：初始备注"];
    let edited = ["个人平台（已编辑）", "account-002", "alice-updated", "edited-login-password!42", "updated@example.com", "其他：修改后保留的备注"];
    session.dispatch(
        "add".into(),
        json!({"command":"item_add", "draft": {
            "title": original[0], "username": original[2],
            "password": {"type":"set", "value":original[3]}, "email":original[4], "notes":original[5],
            "fields":[{"label":"账号", "value":{"type":"set", "value":original[1]}, "hidden":false}]
        }})
        .to_string(),
    );
    let (added, mut events) = response(&rx, "add");
    assert_eq!(added["ok"], true);
    let id = added["value"]["id"].clone();
    assert!(id.is_string());
    let deadline = Instant::now() + Duration::from_secs(15);
    while !events.iter().any(|event| event["type"] == "event" && event["value"]["type"] == "state") {
        events.push(rx.recv_timeout(deadline.saturating_duration_since(Instant::now())).unwrap());
    }
    let listed = command(&session, &rx, "initial-list", json!({"command":"items_list"}));
    assert_eq!(listed["ok"], true);
    let account_id = listed["value"][0]["fields"][0]["id"].clone();
    assert!(account_id.is_string());
    let assert_login = |session: &Session, prefix: &str, expected: [&str; 6]| {
        let listed = command(session, &rx, &format!("{prefix}-list"), json!({"command":"items_list"}));
        assert_eq!(listed["ok"], true);
        let items = listed["value"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        let item = &items[0];
        assert_eq!(item["id"], id);
        assert_eq!(item["title"], expected[0]);
        assert_eq!(item["username"], expected[2]);
        assert_eq!(item["email"], expected[4]);
        assert_eq!(item["fields"][0]["id"], account_id);
        assert_eq!(item["fields"][0]["label"], "账号");
        assert_eq!(item["fields"][0]["value"], expected[1]);
        assert!(!listed.to_string().contains(expected[3]), "the list must not reveal the password");
        let revealed = command(
            session,
            &rx,
            &format!("{prefix}-reveal"),
            json!({
                "command":"item_reveal", "id":id, "parts":{"password":true,"notes":true,"fields":[account_id]}
            }),
        );
        assert_eq!(revealed["ok"], true);
        assert_eq!(revealed["value"]["password"], expected[3]);
        assert_eq!(revealed["value"]["notes"], expected[5]);
        assert_eq!(revealed["value"]["fields"][0]["value"], expected[1]);
    };
    assert_login(&session, "created", original);
    assert_eq!(
        command(
            &session,
            &rx,
            "edit",
            json!({"command":"item_update", "id":id, "patch": {
                "title":edited[0], "username":edited[2], "email":edited[4],
                "password":{"type":"set","value":edited[3]}, "notes":{"type":"set","value":edited[5]},
                "fields":[{"id":account_id,"value":{"type":"set","value":edited[1]}}]
            }})
        )["ok"],
        true
    );
    assert_login(&session, "edited", edited);
    assert_eq!(command(&session, &rx, "remember", json!({"command":"device_unlock_enable"}))["error"]["code"], "keychain_unavailable");
    assert_eq!(command(&session, &rx, "lock", json!({"command":"vault_lock"}))["ok"], true);
    assert_eq!(command(&session, &rx, "locked-reveal", json!({"command":"item_reveal", "id":id,"parts":{"password":true}}))["error"]["code"], "locked");
    session.stop();
    drop(session);
    let reopened = Session::start(data.clone(), config.clone(), "2".into(), receiver.clone(), KdfCost::FAST_INSECURE).unwrap();
    assert_eq!(command(&reopened, &rx, "reopened", json!({"command":"app_state"}))["value"]["phase"], "locked");
    assert_eq!(command(&reopened, &rx, "unlock", json!({"command":"vault_unlock","password":"password123"}))["ok"], true);
    assert_login(&reopened, "restored", edited);
    assert_eq!(command(&reopened, &rx, "copy-password", json!({"command":"item_copy","id":id,"part":{"type":"password"}}))["ok"], true);
    let copied = receiver.text().unwrap().unwrap();
    assert_eq!(copied.as_str(), edited[3]);
    assert!(!receiver.clear_if("different text").unwrap());
    assert!(receiver.clear_if(&copied).unwrap());
    assert!(receiver.text().unwrap().is_none());
    assert_eq!(command(&reopened, &rx, "delete", json!({"command":"item_delete","ids":[id]}))["ok"], true);
    assert_eq!(command(&reopened, &rx, "deleted-list", json!({"command":"items_list"}))["value"], json!([]));
    assert_eq!(command(&reopened, &rx, "lock-deleted", json!({"command":"vault_lock"}))["ok"], true);
    reopened.stop();
    drop(reopened);
    let after_delete = Session::start(data, config, "3".into(), receiver, KdfCost::FAST_INSECURE).unwrap();
    assert_eq!(command(&after_delete, &rx, "unlock-deleted", json!({"command":"vault_unlock","password":"password123"}))["ok"], true);
    assert_eq!(command(&after_delete, &rx, "persistent-deletion", json!({"command":"items_list"}))["value"], json!([]));
    assert_eq!(
        command(&after_delete, &rx, "deleted-reveal", json!({"command":"item_reveal","id":id,"parts":{"password":true}}))["error"]["code"],
        "item_not_found"
    );
}

#[test]
fn startup_rejects_relative_or_non_directory_paths() {
    let (receiver, _) = receiver();
    assert!(Session::start("relative".into(), "relative".into(), "1".into(), receiver.clone(), KdfCost::FAST_INSECURE).is_err());
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("file");
    std::fs::write(&file, b"not a directory").unwrap();
    assert!(Session::start(file, dir.path().to_owned(), "1".into(), receiver, KdfCost::FAST_INSECURE).is_err());
}

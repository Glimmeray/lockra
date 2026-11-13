//! The only module permitting unsafe attributes: JNI's exported symbol names.
//! jni owns local/global references and thread attachment; there are no raw Rust
//! pointers, set_rust_field/get_rust_field, unchecked calls, or unsafe Send impls.
use std::sync::{Arc, LazyLock};
use std::panic::{AssertUnwindSafe, catch_unwind};

use jni::{JNIEnv, JavaVM, objects::{GlobalRef, JObject, JString, JValue}, sys::jstring};
use lockra_core::{KdfCost, ports::{Clipboard, ClipboardImage, PortError}};
use parking_lot::Mutex;
use zeroize::Zeroizing;

use crate::{Receiver, Session};

struct JavaReceiver { vm: JavaVM, object: GlobalRef }
impl JavaReceiver {
    fn call<T>(&self, call: impl FnOnce(&mut JNIEnv<'_>, &JObject<'_>) -> jni::errors::Result<T>) -> Result<T, PortError> {
        let mut env = self.vm.attach_current_thread().map_err(|_| PortError("JVM attachment failed".into()))?;
        let result = env.with_local_frame(16, |env| call(env, self.object.as_obj()));
        // Kotlin exceptions are consumed on this attached worker and mapped to a port
        // failure. Never leave a pending exception poisoning its next JNI operation.
        if env.exception_check().unwrap_or(true) {
            let _ = env.exception_clear();
            return Err(PortError("Android callback failed".into()));
        }
        result.map_err(|_| PortError("Android callback failed".into()))
    }
}
impl Receiver for JavaReceiver {
    fn deliver(&self, message: &str) -> Result<(), PortError> {
        self.call(|env, object| {
            let text = env.new_string(message)?;
            env.call_method(object, "deliver", "(Ljava/lang/String;)V", &[JValue::Object(text.as_ref())])?;
            Ok(())
        })
    }
}
impl Clipboard for JavaReceiver {
    fn set_secret_text(&self, text: &str) -> Result<(), PortError> {
        self.call(|env, object| {
            let text = env.new_string(text)?;
            env.call_method(object, "clipboardSet", "(Ljava/lang/String;)V", &[JValue::Object(text.as_ref())])?;
            Ok(())
        })
    }
    fn text(&self) -> Result<Option<Zeroizing<String>>, PortError> {
        self.call(|env, object| {
            let value = env.call_method(object, "clipboardText", "()Ljava/lang/String;", &[])?.l()?;
            if value.is_null() { return Ok(None); }
            let text = JString::from(value);
            let text: String = env.get_string(&text)?.into();
            Ok(Some(Zeroizing::new(text)))
        })
    }
    fn image(&self) -> Result<Option<ClipboardImage>, PortError> { Ok(None) }
    fn clear_if(&self, expected: &str) -> Result<bool, PortError> {
        self.call(|env, object| {
            let expected = env.new_string(expected)?;
            env.call_method(object, "clipboardClear", "(Ljava/lang/String;)Z", &[JValue::Object(expected.as_ref())])?.z()
        })
    }
}

struct Instance { receiver: Arc<JavaReceiver>, session: Arc<Session> }
static INSTANCES: LazyLock<Mutex<Vec<Instance>>> = LazyLock::new(|| Mutex::new(Vec::new()));
fn instances() -> &'static Mutex<Vec<Instance>> { &INSTANCES }
fn locate(env: &JNIEnv<'_>, object: &JObject<'_>, instances: &[Instance]) -> Result<Option<usize>, String> {
    for (index, instance) in instances.iter().enumerate() {
        if env.is_same_object(object, instance.receiver.object.as_obj()).map_err(|_| "internal")? { return Ok(Some(index)); }
    }
    Ok(None)
}
fn text(env: &mut JNIEnv<'_>, value: &JString<'_>) -> Result<String, String> {
    env.get_string(value).map(Into::into).map_err(|_| "invalid_parameters".into())
}
fn guarded<T>(action: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    catch_unwind(AssertUnwindSafe(action)).unwrap_or_else(|_| Err("internal".into()))
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_dev_lockra_mobile_NativeCore_start(mut env: JNIEnv<'_>, object: JObject<'_>, data: JString<'_>, config: JString<'_>, version: JString<'_>) -> jstring {
    let result = guarded(|| {
        let data = text(&mut env, &data)?;
        let config = text(&mut env, &config)?;
        let version = text(&mut env, &version)?;
        let mut instances = instances().lock();
        if locate(&env, &object, &instances)?.is_some() { return Err("already_started".into()); }
        let receiver = Arc::new(JavaReceiver {
            vm: env.get_java_vm().map_err(|_| "internal")?,
            object: env.new_global_ref(&object).map_err(|_| "internal")?,
        });
        let session = Arc::new(Session::start(data.into(), config.into(), version, receiver.clone(), KdfCost::DEFAULT)?);
        instances.push(Instance { receiver, session });
        Ok(())
    });
    let message = result.err().unwrap_or_default();
    // Allocation errors retain the JVM's pending exception and return null, as JNI requires.
    env.new_string(message).map(JString::into_raw).unwrap_or(std::ptr::null_mut())
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_dev_lockra_mobile_NativeCore_dispatch(mut env: JNIEnv<'_>, object: JObject<'_>, id: JString<'_>, command: JString<'_>) {
    let result = guarded(|| {
        let id = text(&mut env, &id)?;
        let command = text(&mut env, &command)?;
        let session = {
            let instances = instances().lock();
            let index = locate(&env, &object, &instances)?.ok_or("not_started")?;
            instances[index].session.clone()
        };
        session.dispatch(id, command);
        Ok(())
    });
    if let Err(error) = result { let _ = env.throw_new("java/lang/IllegalStateException", error); }
}

#[unsafe(no_mangle)]
pub extern "system" fn Java_dev_lockra_mobile_NativeCore_stop(mut env: JNIEnv<'_>, object: JObject<'_>) {
    let result = guarded(|| {
        let removed = {
            let mut instances = instances().lock();
            locate(&env, &object, &instances)?.map(|index| instances.swap_remove(index))
        };
        if let Some(instance) = removed { instance.session.stop(); }
        Ok(())
    });
    if let Err(error) = result { let _ = env.throw_new("java/lang/IllegalStateException", error); }
}

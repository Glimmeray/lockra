import { type Backend, resolveLocale } from "@lockra/shared";
import {
  BackendProvider,
  I18nProvider,
  NoticeBridge,
  ToasterProvider,
  ToastViewport,
  useAppearance,
  useBackend,
  useItems,
  useToasts,
  useUiState,
} from "@lockra/ui";
import { useEffect, useRef } from "react";
import { NavProvider, useNav } from "./app/nav";
import { phoneScreenOpen } from "./app/phone-screen";
import { VerifyProvider } from "./app/verify";
import { Login } from "./screens/Login";
import { LoginEdit } from "./screens/LoginEdit";
import { LoginReveal } from "./screens/LoginReveal";
import { Logins } from "./screens/Logins";
import { Password } from "./screens/Password";
import { Settings } from "./screens/Settings";
import { Sync } from "./screens/Sync";
import { SyncJoin } from "./screens/SyncJoin";
import { SyncKey } from "./screens/SyncKey";
import { SyncSetup } from "./screens/SyncSetup";
import { SyncStorage } from "./screens/SyncStorage";
import { Unlock } from "./screens/Unlock";
import { Welcome } from "./screens/Welcome";

export function App({ backend }: { backend: Backend }) {
  return (
    <BackendProvider backend={backend}>
      <Root />
    </BackendProvider>
  );
}

function Root() {
  const { state } = useBackend();
  useAppearance(state?.settings);
  const locale = resolveLocale(
    state?.settings.locale ?? "system",
    typeof navigator === "undefined" ? "zh-CN" : navigator.language,
  );
  const toasts = useToasts();
  return (
    <I18nProvider locale={locale} documentLang>
      <ToasterProvider store={toasts}>
        <NoticeBridge />
        <LockWhenLeaving />
        <Screen />
        <ToastViewport toasts={toasts.toasts} onDismiss={toasts.dismiss} />
      </ToasterProvider>
    </I18nProvider>
  );
}

function Screen() {
  const { state } = useBackend();
  if (state === undefined) return null;
  if (state.phase === "no_vault") return <Welcome />;
  if (state.phase === "locked") return <Unlock />;
  return (
    <NavProvider>
      <VerifyProvider>
        <Pages />
      </VerifyProvider>
    </NavProvider>
  );
}

/** The codes, or the page on top of them. */
function Pages() {
  const { route, home, popTo } = useNav();
  const { sync } = useUiState();
  const items = useItems();
  const itemId =
    route?.name === "login" || route?.name === "loginReveal" || route?.name === "loginEdit"
      ? route.id
      : undefined;
  const item = itemId === undefined ? undefined : items?.find((i) => i.id === itemId);
  const present = route?.name === "syncStorage" ? sync.space !== null : itemId === undefined || item !== undefined;
  const seen = useRef<typeof route>(undefined);
  useEffect(() => {
    if (route === undefined) return;
    if (present) {
      seen.current = route;
      return;
    }
    if (seen.current !== route) return;
    if (itemId !== undefined) popTo("logins");
    else home();
  }, [route, present, home, popTo, itemId]);
  switch (route?.name) {
    case undefined:
      return <Logins />;
    case "settings":
      return <Settings />;
    case "password":
      return <Password />;
    case "sync":
      return <Sync />;
    case "syncSetup":
      return <SyncSetup />;
    case "syncKey":
      return <SyncKey />;
    case "syncJoin":
      return <SyncJoin />;
    case "syncStorage":
      return sync.space ? <SyncStorage space={sync.space} /> : null;
    case "logins":
      return <Logins />;
    case "login":
      return item ? <Login key={item.id} item={item} /> : null;
    case "loginEdit":
      if (route.id === undefined) return <LoginEdit key="new" title={route.title} />;
      return item ? <LoginEdit key={item.id} item={item} /> : null;
    case "loginReveal":
      return item ? <LoginReveal key={item.id} item={item} /> : null;
  }
}

/** The vault locks as soon as the app leaves the screen: another app, the home screen, the screen
 *  turned off. The shell locks it as the activity pauses (src-tauri/src/leaving.rs); the webview,
 *  besides, as the page becomes hidden, an event that once never came. Behind a screen of the
 *  phone's own that Lockra opened (the camera, the photo picker), it is not left
 *  (app/phone-screen.ts). */
function LockWhenLeaving() {
  const { backend, state } = useBackend();
  const unlocked = state?.phase === "unlocked";
  useEffect(() => {
    if (!unlocked) return undefined;
    const onChange = () => {
      if (document.visibilityState === "hidden" && !phoneScreenOpen())
        void backend.dispatch({ command: "vault_lock" }).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [backend, unlocked]);
  return null;
}

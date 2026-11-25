import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, Menu, Tray } from "electron";
import { spawn, type ChildProcessByStdio } from "node:child_process";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";

interface HostMessage {
  type: string;
  id?: string;
  ok?: boolean;
  value?: unknown;
  error?: unknown;
  event?: unknown;
  frame?: unknown;
}

let window: BrowserWindow | undefined;
let host: ChildProcessByStdio<Writable, Readable, null> | undefined;
let tray: Tray | undefined;
let nextId = 0;
const pending = new Map<string, { resolve(value: unknown): void; reject(error: unknown): void }>();

function startHost(): void {
  const executable = app.isPackaged
    ? join(process.resourcesPath, "lockra-host.exe")
    : process.env.LOCKRA_HOST_PATH ?? join(__dirname, "..", "..", "..", "target", "debug", "lockra-host.exe");
  const child = spawn(executable, [], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
  host = child;
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message: HostMessage;
    try {
      message = JSON.parse(line) as HostMessage;
    } catch {
      return;
    }
    if (message.type === "event") {
      window?.webContents.send("lockra:event", message.event);
      return;
    }
    if (message.type === "code_frame") {
      window?.webContents.send("lockra:code-frame", message.frame);
      return;
    }
    if (message.type !== "response" || !message.id) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.ok) request.resolve(message.value);
    else request.reject(message.error);
  });
  child.on("exit", (code) => {
    const failure = { code: "internal" };
    for (const request of pending.values()) request.reject(failure);
    pending.clear();
    if (host === child) host = undefined;
    console.error(`Lockra Rust host exited (${code ?? "signal"})`);
  });
}

function request(payload: Record<string, unknown>): Promise<unknown> {
  if (!host?.stdin.writable) return Promise.reject({ code: "internal" });
  const id = `${++nextId}-${randomUUID()}`;
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  pending.set(id, { resolve, reject });
  host.stdin.write(`${JSON.stringify({ id, ...payload })}\n`, (error) => {
    if (!error) return;
    pending.delete(id);
    reject({ code: "internal" });
  });
  return promise;
}

function dispatch(command: unknown): Promise<unknown> {
  return request({ kind: "dispatch", command });
}

// The login entry Lockra writes: its own executable, started hidden.
const LOGIN_ITEM = { path: process.execPath, args: ["--hidden"] };

const NATIVE_COMMANDS: Record<string, true> = {
  sync_pick_folder: true,
  sync_pick_file: true,
  sync_export_file: true,
  sync_import_file: true,
  backup_pick_dir: true,
  import_pick_files: true,
  import_pick_key_file: true,
  restore_pick: true,
  backup_save: true,
  sync_key_save: true,
  export_items_file: true,
  export_otpauth_file: true,
  browser_enable: true,
  browser_disable: true,
  browser_status: true,
  browser_extension: true,
  browser_extension_path: true,
  browser_extension_reveal: true,
  browser_extension_download: true,
};

async function shellCommand(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (command === "lockra_dispatch") return dispatch(args.command);
  if (command === "codes_subscribe" || command === "codes_unsubscribe") return request({ kind: command });
  if (command === "browser_extension_copy") {
    const path = await request({ kind: "native", native_command: "browser_extension_path", args });
    clipboard.writeText(String(path));
    return null;
  }
  if (command === "autostart_get") return app.getLoginItemSettings(LOGIN_ITEM).openAtLogin;
  if (command === "autostart_set") {
    app.setLoginItemSettings({ openAtLogin: Boolean(args.on), ...LOGIN_ITEM });
    return app.getLoginItemSettings(LOGIN_ITEM).openAtLogin;
  }
  if (NATIVE_COMMANDS[command]) return request({ kind: "native", native_command: command, args });
  throw { code: "feature_unavailable" };
}

async function createWindow(): Promise<void> {
  window = new BrowserWindow({
    width: 1100,
    height: 760,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.on("will-navigate", (event, url) => {
    const allowed = process.env.VITE_DEV_SERVER_URL;
    if (allowed && url.startsWith(allowed)) return;
    if (!allowed && url.startsWith("file://")) return;
    event.preventDefault();
  });
  if (process.env.VITE_DEV_SERVER_URL) await window.loadURL(process.env.VITE_DEV_SERVER_URL);
  else await window.loadFile(join(__dirname, "..", "dist", "index.html"));
  window.once("ready-to-show", () => {
    if (!process.argv.includes("--hidden")) window?.show();
  });
  window.on("closed", () => { window = undefined; });
}

// IPC answers travel as `{ ok, value }` / `{ ok, error }`: Electron turns a rejected plain object
// into `new Error("[object Object]")`, which would lose the core's error code.
function envelope(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    (value) => ({ ok: true, value: value ?? null }),
    (error: unknown) => ({ ok: false, error: typeof error === "object" && error !== null && "code" in error ? error : { code: "internal" } }),
  );
}

app.whenReady().then(async () => {
  app.setAppUserModelId("dev.lockra.desktop");
  startHost();
  ipcMain.handle("lockra:dispatch", (_event, command: unknown) => envelope(dispatch(command)));
  ipcMain.handle("lockra:shell", (_event, command: string, args?: Record<string, unknown>) => envelope(shellCommand(command, args)));
  ipcMain.handle("lockra:clipboard-write", (_event, value: string) => clipboard.writeText(value));
  ipcMain.handle("lockra:protect-content", (_event, protect: boolean) => window?.setContentProtection(protect));
  ipcMain.handle("lockra:pick", async (_event, options: { kind: string; save?: boolean; defaultPath?: string }) => {
    const filters = options.kind === "images" ? [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }]
      : options.kind === "backup" ? [{ name: "Lockra backup", extensions: ["lockrabackup", "lockra"] }]
      : options.kind === "logins" ? [{ name: "Password exports", extensions: ["csv", "json", "1pux", "kdbx"] }]
      : options.kind === "text" ? [{ name: "Text", extensions: ["txt"] }]
      : options.kind === "sync" ? [{ name: "Lockra sync", extensions: ["lockrasync"] }] : [];
    if (options.save) {
      const result = await dialog.showSaveDialog(window!, { defaultPath: options.defaultPath, filters });
      return result.canceled ? null : result.filePath ?? null;
    }
    const result = await dialog.showOpenDialog(window!, { properties: [options.kind === "folder" ? "openDirectory" : "openFile", ...(options.kind === "files" ? ["multiSelections" as const] : [])], filters });
    return result.canceled ? null : result.filePaths;
  });
  tray = new Tray(nativeImage.createEmpty());
  tray.setToolTip("Lockra");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Lockra", click: () => { if (!window) void createWindow(); else { window.show(); window.focus(); } } },
    { label: "Lock vault", click: () => { void request({ command: "vault_lock" }); } },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]));
  await createWindow();
});

app.on("before-quit", () => {
  host?.stdin.end();
  host?.kill();
  tray?.destroy();
});

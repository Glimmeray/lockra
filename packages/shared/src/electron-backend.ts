import type {
  Backend,
  EventListener,
  ExportItemsFile,
  FrameListener,
  ImportPickKind,
  SaveSyncKey,
  ScanJoin,
  ScanTexts,
  Unsubscribe,
} from "./backend";
import type { BrowserId, BrowserStatus, CommandName, CommandOf, ExtensionFolder, ResultOf, UiState } from "./schema";
import { LockraError } from "./backend";
import {
  RESULT_SCHEMAS,
  coreErrorSchema,
  hasResult,
  uiEventSchema,
  uiStateSchema,
  codesFrameSchema,
} from "./schema";


export interface ElectronTransport {
  dispatch(command: unknown): Promise<unknown>;
  shell(command: string, args?: Record<string, unknown>): Promise<unknown>;
  pick(options: { kind: string; save?: boolean; defaultPath?: string }): Promise<unknown>;
  onEvent(listener: (event: unknown) => void): Unsubscribe;
  onCodeFrame(listener: (frame: unknown) => void): Unsubscribe;
}

declare global {
  interface Window {
    lockraElectron?: ElectronTransport;
  }
}

const transport: ElectronTransport = {
  dispatch(command) {
    if (!window.lockraElectron) return Promise.reject({ code: "internal" });
    return window.lockraElectron.dispatch(command);
  },
  shell(command, args) {
    if (!window.lockraElectron) return Promise.reject({ code: "internal" });
    return window.lockraElectron.shell(command, args);
  },
  pick(options) {
    if (!window.lockraElectron) return Promise.reject({ code: "internal" });
    return window.lockraElectron.pick(options);
  },
  onEvent(listener) {
    if (!window.lockraElectron) return () => undefined;
    return window.lockraElectron.onEvent(listener);
  },
  onCodeFrame(listener) {
    if (!window.lockraElectron) return () => undefined;
    return window.lockraElectron.onCodeFrame(listener);
  },
};

export class ElectronBackend implements Backend {
  private readonly listeners = new Set<EventListener>();
  private readonly stopEvents: Unsubscribe;
  private frameListeners = new Set<FrameListener>();
  private readonly stopFrames: Unsubscribe;

  constructor(private readonly bridge: ElectronTransport = transport) {
    this.stopEvents = bridge.onEvent((raw) => {
      const parsed = uiEventSchema.safeParse(raw);
      if (parsed.success) for (const listener of this.listeners) listener(parsed.data);
      else console.error("lockra: an event does not match the contract", parsed.error.issues);
    });
    this.stopFrames = bridge.onCodeFrame((raw) => {
      const parsed = codesFrameSchema.safeParse(raw);
      if (parsed.success) for (const listener of this.frameListeners) listener(parsed.data);
      else console.error("lockra: a code frame does not match the contract", parsed.error.issues);
    });
  }

  async getState(): Promise<UiState> {
    return uiStateSchema.parse(await this.call({ command: "app_state" }));
  }

  dispatch<C extends CommandName>(command: CommandOf<C>): Promise<ResultOf<C>>;
  async dispatch(command: CommandOf<CommandName>): Promise<unknown> {
    const raw = await this.call(command);
    return hasResult(command.command) ? RESULT_SCHEMAS[command.command].parse(raw) : null;
  }

  on(listener: EventListener): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async subscribeCodes(onFrame: FrameListener): Promise<Unsubscribe> {
    const first = this.frameListeners.size === 0;
    this.frameListeners.add(onFrame);
    if (first) {
      try {
        await this.callShell("codes_subscribe");
      } catch (error) {
        this.frameListeners.delete(onFrame);
        throw error;
      }
    }
    let active = true;
    return async () => {
      if (!active) return;
      active = false;
      this.frameListeners.delete(onFrame);
      if (this.frameListeners.size === 0) await this.callShell("codes_unsubscribe");
    };
  }

  async pickImportFiles(kind: ImportPickKind = "any"): Promise<boolean> {
    const picked = await this.bridge.pick({ kind: kind === "any" ? "files" : kind });
    const paths = Array.isArray(picked) ? picked.filter((path): path is string => typeof path === "string") : [];
    return paths.length === 0 ? false : Boolean(await this.callShell("import_pick_files", { paths }));
  }
  async pickKeyFile(): Promise<boolean> {
    const path = await this.pickSingle("any");
    return path === null ? false : Boolean(await this.callShell("import_pick_key_file", { path }));
  }
  addEntryFromImage(): Promise<string | null> { return this.unavailable(); }
  scanImport(_texts: ScanTexts): Promise<boolean> { return this.unavailable(); }
  scanJoin(_texts: ScanTexts, _join: ScanJoin): Promise<boolean> { return this.unavailable(); }
  async saveBackup(separatePassword?: string): Promise<string | null> {
    const picked = await this.bridge.pick({ kind: "backup", save: true, defaultPath: "lockra-backup.lockrabackup" });
    return typeof picked === "string" ? (await this.callShell("backup_save", { path: picked, separate_password: separatePassword ?? null })) as string : null;
  }
  async saveSyncKey(args: SaveSyncKey): Promise<boolean> {
    const picked = await this.bridge.pick({ kind: "text", save: true, defaultPath: args.fileName });
    return typeof picked === "string" ? Boolean(await this.callShell("sync_key_save", { ...args, path: picked })) : false;
  }
  async pickBackupDir(): Promise<string | null> {
    return this.pickFolder("backup_pick_dir");
  }
  async pickSyncFolder(): Promise<string | null> {
    return this.pickFolder("sync_pick_folder");
  }
  async pickSyncFile(): Promise<string | null> {
    const path = await this.pickSingle("sync");
    return path === null ? null : (await this.callShell("sync_pick_file", { path })) as string;
  }
  async exportSyncFile(): Promise<string | null> {
    const path = await this.pickSingle("sync", { save: true, defaultPath: "lockra-sync.lockrasync" });
    return path === null ? null : (await this.callShell("sync_export_file", { path })) as string;
  }
  async importSyncFile(): Promise<boolean> {
    const path = await this.pickSingle("sync");
    return path === null ? false : Boolean(await this.callShell("sync_import_file", { path }));
  }
  async browserEnable(browsers: readonly BrowserId[]): Promise<BrowserStatus[]> { return (await this.callShell("browser_enable", { browsers: [...browsers] })) as BrowserStatus[]; }
  async browserDisable(): Promise<BrowserStatus[]> { return (await this.callShell("browser_disable")) as BrowserStatus[]; }
  async browserStatus(): Promise<BrowserStatus[]> { return (await this.callShell("browser_status")) as BrowserStatus[]; }
  async browserExtension(): Promise<ExtensionFolder | null> { return (await this.callShell("browser_extension")) as ExtensionFolder | null; }
  async browserExtensionCopy(): Promise<void> { await this.callShell("browser_extension_copy"); }
  async browserExtensionReveal(): Promise<boolean> { return Boolean(await this.callShell("browser_extension_reveal")); }
  async browserExtensionDownload(): Promise<string | null> { return (await this.callShell("browser_extension_download")) as string | null; }
  async launchAtLogin(): Promise<boolean | null> { return Boolean(await this.callShell("autostart_get")); }
  async setLaunchAtLogin(on: boolean): Promise<boolean> { return Boolean(await this.callShell("autostart_set", { on })); }
  async quickAccessDone(_copied: boolean): Promise<void> { return; }
  async pickRestoreFile(): Promise<boolean> {
    const path = await this.pickSingle("backup");
    return path === null ? false : Boolean(await this.callShell("restore_pick", { path }));
  }
  async exportOtpauthFile(entryIds: readonly string[], password?: string, reason?: string): Promise<string | null> {
    const picked = await this.bridge.pick({ kind: "text", save: true, defaultPath: "lockra-export.txt" });
    return typeof picked === "string" ? (await this.callShell("export_otpauth_file", { entry_ids: [...entryIds], password: password ?? null, reason: reason ?? null, path: picked })) as string : null;
  }
  async exportItemsFile(args: ExportItemsFile): Promise<string | null> {
    const picked = await this.bridge.pick({ kind: args.format === "kdbx" ? "backup" : "logins", save: true });
    return typeof picked === "string" ? (await this.callShell("export_items_file", { ...args, ids: [...args.ids], path: picked, password: args.password ?? null, reason: args.reason ?? null, kdbx_password: args.kdbxPassword ?? null })) as string : null;
  }
  openRelease(): Promise<string | null> { return this.unavailable(); }

  dispose(): void {
    this.stopEvents();
    this.stopFrames();
    this.listeners.clear();
    this.frameListeners.clear();
  }

  private async call(command: unknown): Promise<unknown> {
    return this.deliver(() => this.bridge.dispatch(command));
  }
  private async callShell(command: string, args?: Record<string, unknown>): Promise<unknown> {
    return this.deliver(() => this.bridge.shell(command, args));
  }

  /** Runs one bridge call: unwraps the shell's `{ ok }` answer and maps a refusal to `LockraError`. */
  private async deliver(run: () => Promise<unknown>): Promise<unknown> {
    try {
      const raw = await run();
      if (raw !== null && typeof raw === "object" && "ok" in raw) {
        const answer = raw as { ok: boolean; value?: unknown; error?: unknown };
        if (answer.ok) return answer.value;
        throw answer.error ?? { code: "internal" };
      }
      return raw;
    } catch (error: unknown) {
      const parsed = coreErrorSchema.safeParse(error);
      throw parsed.success ? new LockraError(parsed.data.code, parsed.data.retry_at_ms) : new LockraError("internal");
    }
  }

  private async pickSingle(kind: string, options: { save?: boolean; defaultPath?: string } = {}): Promise<string | null> {
    const picked = await this.bridge.pick({ kind, ...options });
    return typeof picked === "string" ? picked : Array.isArray(picked) && typeof picked[0] === "string" ? picked[0] : null;
  }

  private async pickFolder(command: "backup_pick_dir" | "sync_pick_folder"): Promise<string | null> {
    const picked = await this.bridge.pick({ kind: "folder" });
    const paths = Array.isArray(picked) ? picked : [];
    const path = typeof paths[0] === "string" ? paths[0] : null;
    return path === null ? null : (await this.callShell(command, { path })) as string;
  }

  private unavailable<T>(): Promise<T> {
    return Promise.reject(new LockraError("feature_unavailable"));
  }
}

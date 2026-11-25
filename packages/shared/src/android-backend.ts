import { z } from "zod";
import { LockraError, type Backend, type EventListener, type Unsubscribe } from "./backend";
import { coreErrorSchema, hasResult, RESULT_SCHEMAS, uiCommandSchema, uiEventSchema, uiStateSchema, type CommandName, type CommandOf, type ResultOf, type UiState } from "./schema";

export interface AndroidTransport {
  postMessage(message: string): void;
  onmessage: ((event: { data: string }) => void) | null;
}

declare global {
  interface Window { lockraAndroid?: AndroidTransport; }
}

const responseSchema = z.discriminatedUnion("ok", [
  z.object({ type: z.literal("response"), id: z.string(), ok: z.literal(true), value: z.unknown() }),
  z.object({ type: z.literal("response"), id: z.string(), ok: z.literal(false), error: coreErrorSchema }),
]);
const eventSchema = z.object({ type: z.literal("event"), value: uiEventSchema });
const unavailable = (): Promise<never> => Promise.reject(new LockraError("feature_unavailable"));

/** Android's origin-scoped WebMessageListener, never the page's window message channel. */
export class AndroidBackend implements Backend {
  private readonly listeners = new Set<EventListener>();
  private readonly pending = new Map<string, { resolve(value: unknown): void; reject(error: LockraError): void }>();
  private sequence = 0;
  private disposed = false;

  constructor(private readonly bridge: AndroidTransport = requireBridge()) {
    bridge.onmessage = ({ data }) => {
      let raw: unknown;
      try { raw = JSON.parse(data); } catch { this.failPending(); return; }
      const event = eventSchema.safeParse(raw);
      if (event.success) {
        for (const listener of this.listeners) listener(event.data.value);
        return;
      }
      const response = responseSchema.safeParse(raw);
      if (!response.success) { this.failPending(); return; }
      const answer = response.data;
      const request = this.pending.get(answer.id);
      if (!request) return;
      this.pending.delete(answer.id);
      if (answer.ok) request.resolve(answer.value);
      else request.reject(new LockraError(answer.error.code, answer.error.retry_at_ms));
    };
  }

  async getState(): Promise<UiState> { return uiStateSchema.parse(await this.dispatch({ command: "app_state" })); }

  dispatch<C extends CommandName>(command: CommandOf<C>): Promise<ResultOf<C>>;
  async dispatch(command: CommandOf<CommandName>): Promise<unknown> {
    const parsed = uiCommandSchema.safeParse(command);
    if (!parsed.success) throw new LockraError("internal");
    if (this.disposed) throw new LockraError("internal");
    const id = String(++this.sequence);
    const raw = await new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.bridge.postMessage(JSON.stringify({ id, command: parsed.data })); }
      catch { this.pending.delete(id); reject(new LockraError("internal")); }
    });
    if (hasResult(command.command)) {
      const result = RESULT_SCHEMAS[command.command].safeParse(raw);
      if (!result.success) throw new LockraError("internal");
      return result.data;
    }
    if (raw !== null) throw new LockraError("internal");
    return null;
  }

  on(listener: EventListener): Unsubscribe { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  dispose(): void {
    this.disposed = true;
    this.bridge.onmessage = null;
    this.listeners.clear();
    this.failPending();
  }
  private failPending(): void {
    for (const request of this.pending.values()) request.reject(new LockraError("internal"));
    this.pending.clear();
  }

  /** A request the activity answers itself (a picker, never a core command); the same envelopes. */
  private async native<T>(kind: string, schema: z.ZodType<T>): Promise<T> {
    if (this.disposed) throw new LockraError("internal");
    const id = String(++this.sequence);
    const raw = await new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.bridge.postMessage(JSON.stringify({ id, native: kind })); }
      catch { this.pending.delete(id); reject(new LockraError("internal")); }
    });
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw new LockraError("internal");
    return parsed.data;
  }

  subscribeCodes = unavailable;
  pickImportFiles = unavailable;
  pickKeyFile = unavailable;
  addEntryFromImage = unavailable;
  scanImport = unavailable;
  scanJoin = unavailable;
  saveBackup = unavailable;
  saveSyncKey = unavailable;
  pickBackupDir = unavailable;
  pickSyncFolder = unavailable;
  pickSyncFile = () => this.native("syncPickFile", z.string().nullable());
  exportSyncFile = () => this.native("syncExportFile", z.string().nullable());
  importSyncFile = () => this.native("syncImportFile", z.boolean());
  browserEnable = unavailable;
  browserDisable = unavailable;
  browserStatus = unavailable;
  browserExtension = unavailable;
  browserExtensionCopy = unavailable;
  browserExtensionReveal = unavailable;
  browserExtensionDownload = unavailable;
  launchAtLogin = unavailable;
  setLaunchAtLogin = unavailable;
  quickAccessDone = unavailable;
  pickRestoreFile = unavailable;
  exportOtpauthFile = unavailable;
  exportItemsFile = unavailable;
  openRelease = unavailable;
}

function requireBridge(): AndroidTransport {
  if (!window.lockraAndroid) throw new LockraError("feature_unavailable");
  return window.lockraAndroid;
}

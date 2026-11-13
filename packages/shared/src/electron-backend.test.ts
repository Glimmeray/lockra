import type { CodesFrame, UiEvent } from "./schema";
import { ElectronBackend, type ElectronTransport } from "./electron-backend";

function fake(answers: Record<string, unknown> = {}) {
  const calls: Array<{ kind: string; command?: unknown; args?: unknown }> = [];
  let eventListener: ((event: unknown) => void) | undefined;
  let frameListener: ((frame: unknown) => void) | undefined;
  const transport: ElectronTransport = {
    dispatch: async (command) => {
      calls.push({ kind: "dispatch", command });
      return { phase: "no_vault", app_version: "test" };
    },
    shell: async (command, args) => {
      calls.push({ kind: command, args });
      return answers[command] ?? null;
    },
    pick: async (options) => (options.save ? "C:/out/export.txt" : ["C:/Lockra"]),
    onEvent: (listener) => {
      eventListener = listener;
      return () => { eventListener = undefined; };
    },
    onCodeFrame: (listener) => {
      frameListener = listener;
      return () => { frameListener = undefined; };
    },
  };
  return {
    transport,
    calls,
    emitEvent: (event: UiEvent) => eventListener?.(event),
    emitFrame: (frame: CodesFrame) => frameListener?.(frame),
  };
}

describe("ElectronBackend", () => {
  it("shares one native code stream across listeners and validates frames", async () => {
    const f = fake();
    const backend = new ElectronBackend(f.transport);
    const first: CodesFrame[] = [];
    const second: CodesFrame[] = [];
    const stopFirst = await backend.subscribeCodes((frame) => first.push(frame));
    const stopSecond = await backend.subscribeCodes((frame) => second.push(frame));

    expect(f.calls).toEqual([{ kind: "codes_subscribe" }]);
    f.emitFrame({ at_ms: 1, codes: [] });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);

    await stopFirst();
    expect(f.calls).toEqual([{ kind: "codes_subscribe" }]);
    await stopSecond();
    expect(f.calls).toEqual([{ kind: "codes_subscribe" }, { kind: "codes_unsubscribe" }]);
    backend.dispose();
  });

  it("dispatches UI commands through the Rust host", async () => {
    const f = fake();
    const backend = new ElectronBackend(f.transport);
    await backend.dispatch({ command: "vault_lock" });
    expect(f.calls[0]).toEqual({ kind: "dispatch", command: { command: "vault_lock" } });
    backend.dispose();
  });

  it("passes a picked folder to the Rust host", async () => {
    const f = fake({ sync_pick_folder: "C:/Lockra" });
    const backend = new ElectronBackend(f.transport);
    await expect(backend.pickSyncFolder()).resolves.toBe("C:/Lockra");
    expect(f.calls).toEqual([{ kind: "sync_pick_folder", args: { path: "C:/Lockra" } }]);
    backend.dispose();
  });

  it("sends the OTP export's entries, proof and chosen file to the Rust host", async () => {
    const f = fake({ export_otpauth_file: "export.txt" });
    const backend = new ElectronBackend(f.transport);
    await expect(backend.exportOtpauthFile(["a", "b"], "correct horse")).resolves.toBe("export.txt");
    expect(f.calls).toEqual([
      {
        kind: "export_otpauth_file",
        args: { entry_ids: ["a", "b"], password: "correct horse", reason: null, path: "C:/out/export.txt" },
      },
    ]);
    backend.dispose();
  });

  it("asks the Rust host for the logins file and reports its name", async () => {
    const f = fake({ export_items_file: "logins.kdbx" });
    const backend = new ElectronBackend(f.transport);
    await expect(
      backend.exportItemsFile({ ids: ["x"], format: "kdbx", acknowledged: false, kdbxPassword: "another password" }),
    ).resolves.toBe("logins.kdbx");
    const call = f.calls[0];
    expect(call?.kind).toBe("export_items_file");
    expect(call?.args).toMatchObject({ ids: ["x"], format: "kdbx", path: "C:/out/export.txt" });
    backend.dispose();
  });

  it("passes every browser command through and keeps the shell's answers", async () => {
    const statuses = [{ id: "chrome", profiles: [], manifest: true }];
    const f = fake({ browser_status: statuses, browser_extension_reveal: true, launch_at_login: null });
    const backend = new ElectronBackend(f.transport);
    await expect(backend.browserEnable(["chrome"])).resolves.toEqual(null);
    await expect(backend.browserStatus()).resolves.toEqual(statuses);
    await expect(backend.browserExtensionReveal()).resolves.toBe(true);
    expect(f.calls.map((call) => call.kind)).toEqual(["browser_enable", "browser_status", "browser_extension_reveal"]);
    expect(f.calls[0]?.args).toEqual({ browsers: ["chrome"] });
    backend.dispose();
  });
});

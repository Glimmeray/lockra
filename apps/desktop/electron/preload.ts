import { contextBridge, ipcRenderer } from "electron";

const lockra = Object.freeze({
  dispatch: (command: unknown): Promise<unknown> => ipcRenderer.invoke("lockra:dispatch", command),
  shell: (command: string, args?: Record<string, unknown>): Promise<unknown> => ipcRenderer.invoke("lockra:shell", command, args),
  writeClipboard: (value: string): Promise<void> => ipcRenderer.invoke("lockra:clipboard-write", value),
  protectContent: (protect: boolean): Promise<void> => ipcRenderer.invoke("lockra:protect-content", protect),
  pick: (options: { kind: string; save?: boolean; defaultPath?: string }): Promise<unknown> => ipcRenderer.invoke("lockra:pick", options),
  onCodeFrame: (listener: (frame: unknown) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => listener(payload);
    ipcRenderer.on("lockra:code-frame", handler);
    return () => ipcRenderer.removeListener("lockra:code-frame", handler);
  },
  onEvent: (listener: (event: unknown) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown): void => listener(payload);
    ipcRenderer.on("lockra:event", handler);
    return () => ipcRenderer.removeListener("lockra:event", handler);
  },
});

contextBridge.exposeInMainWorld("lockraElectron", lockra);

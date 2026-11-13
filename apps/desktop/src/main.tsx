import { isTauri } from "@tauri-apps/api/core";
import { ElectronBackend, type Backend, type ElectronTransport, TauriBackend } from "@lockra/shared";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { installContextMenuPolicy } from "./app/context-menu";
import "./index.css";

declare global {
  interface Window { lockraElectron?: ElectronTransport; }
}


async function createBackend(): Promise<Backend> {
  // `pnpm dev` in a browser: an in-memory core with sample accounts. `import.meta.env.DEV` is a
  // build-time constant, so a release build carries neither this branch nor the mock module.
  if (import.meta.env.DEV && !isTauri() && !window.lockraElectron) {
    // Development-only mock boundary keeps sample data out of release builds.
    const { MockBackend, sampleEntries, sampleItems } = await import("@lockra/shared/mock");
    const entries = sampleEntries();
    const backend = new MockBackend({ entries, phase: "locked", passwords: true, items: sampleItems(entries) });
    return backend;
  }
  if (window.lockraElectron) return new ElectronBackend();
  return new TauriBackend();
}

// No webview context menu inside the client (text fields keep theirs); the browser preview keeps it.
installContextMenuPolicy(document, { enabled: isTauri() });

const container = document.getElementById("root");
if (!container) throw new Error("#root missing");
const backend = await createBackend();
/** The mounted app: a test unmounts it before its environment goes away. */
export const root = createRoot(container);
root.render(
  <StrictMode>
    <App backend={backend} />
  </StrictMode>,
);

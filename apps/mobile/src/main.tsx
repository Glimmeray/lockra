import { type Backend, AndroidBackend } from "@lockra/shared";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import "./index.css";

async function createBackend(): Promise<Backend> {
  if (window.lockraAndroid) return new AndroidBackend();
  // `pnpm dev` in a browser: an in-memory core with sample accounts. `import.meta.env.DEV` is a
  // build-time constant, so a release bundle carries neither this branch nor the mock module.
  if (import.meta.env.DEV) {
    const { MockBackend, sampleEntries, sampleItems } = await import("@lockra/shared/mock");
    const entries = sampleEntries();
    return new MockBackend({
      entries,
      phase: "locked",
      passwords: true,
      items: sampleItems(entries),
    });
  }
  throw new Error("Android native bridge unavailable");
}

const container = document.getElementById("root");
if (!container) throw new Error("#root missing");
const backend = await createBackend();
createRoot(container).render(
  <StrictMode>
    <App backend={backend} />
  </StrictMode>,
);

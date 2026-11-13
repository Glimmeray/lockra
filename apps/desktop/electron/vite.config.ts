import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "electron-dist",
    emptyOutDir: true,
    target: "node22",
    lib: {
      entry: {
        main: "electron/main.ts",
        preload: "electron/preload.ts",
      },
      formats: ["cjs"],
    },
    rollupOptions: {
      external: ["electron", "node:child_process", "node:readline", "node:path", "node:crypto", "node:stream"],
      output: {
        entryFileNames: "[name].cjs",
        chunkFileNames: "chunks/[name].cjs",
      },
    },
  },
});

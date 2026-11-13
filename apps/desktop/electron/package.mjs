import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build, Platform, Arch } from "electron-builder";

const directory = fileURLToPath(new URL("../", import.meta.url));
const { version } = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
function run(program, args) {
  const result = spawnSync(program, args, { cwd: directory, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run("corepack", ["pnpm", "run", "electron:build"]);
run("cargo", ["build", "--manifest-path", "src-tauri/Cargo.toml", "--features", "host", "--bin", "lockra-host", "--release"]);
await build({
  projectDir: directory,
  targets: Platform.WINDOWS.createTarget("nsis", Arch.x64),
  publish: "never",
  config: { extends: "electron-builder.yml", extraMetadata: { version } },
});

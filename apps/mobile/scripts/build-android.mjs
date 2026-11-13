import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const profile = process.argv[2] ?? "debug";
if (profile !== "debug" && profile !== "release") throw new Error("Expected debug or release");
const windows = process.platform === "win32";
const args = process.argv.slice(3).filter(argument => argument !== "--");
const tasks = profile === "debug" ? ["assembleDebug"] : ["assembleRelease", "bundleRelease"];
const gradleArgs = [...tasks, ...args];
const result = spawnSync(windows ? "cmd.exe" : "./gradlew", windows ? ["/d", "/c", "gradlew.bat", ...gradleArgs] : gradleArgs, {
  cwd: fileURLToPath(new URL("../src-tauri/gen/android/", import.meta.url)),
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);

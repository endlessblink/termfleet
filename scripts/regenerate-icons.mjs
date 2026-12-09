// Regenerate every native app icon (Linux, Windows .ico, macOS .icns, Android, iOS)
// from the approved fleet icon (B3 family, Noam 2026-12-09). The Linux launcher /
// dock icon is public/brand/termfleet-fleet-master.svg, which wraps icon-512.png.
import { copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const source1024 = "public/brand/app-icon-source-1024.png";

execFileSync("npx", ["tauri", "icon", source1024, "--ios-color", "#201a1e"], { stdio: "inherit" });
copyFileSync(source1024, "src-tauri/icons/icon-source-1024.png");

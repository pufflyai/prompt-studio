import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

// macOS rejects notification authorization for the stock, linker-signed Electron
// executable. Give the disposable development app its own identity without
// changing the installed dependency or borrowing the release app's permission.
export const prepareMacDesktop = (desktop: string, directory: string) => {
  const electron: string = createRequire(join(desktop, "package.json"))("electron");
  const source = resolve(dirname(electron), "../..");
  const app = join(mkdtempSync(join(directory, "mac-")), "Prompt Studio Lab.app");
  const plist = join(app, "Contents/Info.plist");
  execFileSync("/usr/bin/ditto", [source, app]);
  for (const [key, value] of [
    ["CFBundleIdentifier", "studio.prompt.desktop.lab"],
    ["CFBundleName", "Prompt Studio Lab"],
    ["CFBundleDisplayName", "Prompt Studio Lab"],
  ] as const) {
    execFileSync("/usr/bin/plutil", ["-replace", key, "-string", value, plist]);
  }
  execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", app]);
  return join(app, "Contents/MacOS/Electron");
};

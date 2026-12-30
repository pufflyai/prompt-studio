import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { TestInfo } from "@playwright/test";
import { redactSensitiveText } from "pst-logging";

export const attachPackagedLogs = async (
  home: string,
  tokens: string[],
  info: Pick<TestInfo, "outputPath" | "attach">,
) => {
  for (const [name, filename] of [
    ["runtime-log", "logs.jsonl"],
    ["runtime-output", "desktop-runtime.log"],
  ] as const) {
    const source = join(home, filename);
    if (!existsSync(source)) continue;
    const path = info.outputPath(`${basename(home)}-${filename}`);
    writeFileSync(path, redactSensitiveText(readFileSync(source, "utf8"), tokens));
    await info.attach(name, { path, contentType: "text/plain" });
  }
};

// Distinguish a missing main module from other failures that open the same recovery screen.
const failedMainImport = (home: string) => {
  const path = join(home, "logs.jsonl");
  if (!existsSync(path)) return false;
  return readFileSync(path, "utf8")
    .split("\n")
    .some((line) => {
      try {
        const record = JSON.parse(line);
        return (
          record.event === "desktop.workbench.error" &&
          /^Failed to fetch dynamically imported module: http:\/\/127\.0\.0\.1:\d+\/assets\/main-[\w-]+\.js$/.test(
            record.message,
          )
        );
      } catch {
        return false;
      }
    });
};

export const startupFailure = (error: unknown, home: string, tokens: string[]) => {
  const path = join(home, "desktop-runtime.log");
  const output = existsSync(path) ? readFileSync(path, "utf8").trimEnd().split("\n").slice(-50).join("\n") : "";
  const reason = error instanceof Error ? error.message : String(error);
  const detail =
    reason.startsWith("Desktop startup failed:") && failedMainImport(home)
      ? "\nWorkbench main module fetch failed."
      : "";
  return new Error(redactSensitiveText(`${reason}${detail}\nLast runtime output lines:\n${output}`, tokens));
};

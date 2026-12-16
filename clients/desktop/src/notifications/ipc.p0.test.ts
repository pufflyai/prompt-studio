import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initialNotificationSettings } from "pstdio-api-contracts";
import { loadSettings } from "./ipc";

test("only a missing device preference starts silent session alerts with no extension grants", () => {
  const home = mkdtempSync(join(tmpdir(), "desktop-alerts-"));
  try {
    const path = join(home, "desktop-notifications.json");
    expect(loadSettings(path)).toEqual({
      mode: "away",
      question: true,
      approval: true,
      success: true,
      failure: true,
      sound: false,
      extensions: [],
    });
    const saved = {
      ...initialNotificationSettings(),
      mode: "never" as const,
      sound: true,
      failure: false,
      extensions: ["trusted"],
    };
    writeFileSync(path, JSON.stringify(saved));
    expect(loadSettings(path)).toEqual(saved);
    writeFileSync(path, "{");
    expect(loadSettings(path)).toMatchObject({ mode: "never", extensions: [] });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

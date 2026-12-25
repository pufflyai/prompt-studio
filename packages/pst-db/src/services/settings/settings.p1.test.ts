import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { DbClient } from "../../db/connection.pglite";
import { createDb } from "../../db/connection.pglite";
import { createSettingsDBService } from "./settings";

let close: () => Promise<void>;
let settingsService: ReturnType<typeof createSettingsDBService>;

beforeEach(async () => {
  const conn = await createDb({ path: ":memory:" });
  const db: DbClient = conn.db;
  close = conn.close;
  settingsService = createSettingsDBService(db);
});

afterEach(async () => {
  try {
    await close();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    settingsService = undefined!;
  }
});

describe("settings service", () => {
  test("keeps team and policy visibility independent", async () => {
    await expect(settingsService.get()).resolves.toMatchObject({ teams_enabled: false });
    await settingsService.update({ managed_extensions_enabled: true });
    await settingsService.update({ teams_enabled: true });
    await expect(settingsService.get()).resolves.toMatchObject({
      teams_enabled: true,
      managed_extensions_enabled: true,
    });
    await settingsService.update({ managed_extensions_enabled: false });
    await expect(settingsService.get()).resolves.toMatchObject({
      teams_enabled: true,
      managed_extensions_enabled: false,
    });
    await settingsService.update({ teams_enabled: false });
    await expect(settingsService.get()).resolves.toMatchObject({ teams_enabled: false });
  });
  test("defaults policy visibility to off", async () => {
    await expect(settingsService.get()).resolves.toMatchObject({ managed_extensions_enabled: false });
  });
});

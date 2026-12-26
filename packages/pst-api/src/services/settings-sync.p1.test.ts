import { expect, test } from "bun:test";
import { createDb, createSettingsDBService } from "pst-db";
import { EventBus } from "../features/sync/event-bus";
import { createLegacySyncState } from "../features/sync/legacy-sync-state";
import { createSettingsService } from "./settings-service";
import { createSyncService } from "./sync-service";

test("publishes confirmed settings and restores them in a new sync snapshot", async () => {
  const connection = await createDb({ path: ":memory:" });
  try {
    const settingsDb = createSettingsDBService(connection.db);
    const eventBus = new EventBus();
    const settings = createSettingsService({
      settingsDb,
      eventBus,
    });
    const sync = createSyncService({ state: createLegacySyncState(connection.db) });
    await settings.get();
    expect((await sync.getFullState()).settings).toEqual([
      expect.objectContaining({
        id: "global",
        teams_enabled: false,
        managed_extensions_enabled: false,
      }),
    ]);
    const events: unknown[] = [];
    const unsubscribe = eventBus.subscribe((event) => events.push(event));
    await settings.update({ teams_enabled: true, managed_extensions_enabled: true });
    expect(events).toContainEqual(
      expect.objectContaining({
        table: "settings",
        op: "set",
        data: expect.objectContaining({
          id: "global",
          teams_enabled: true,
          managed_extensions_enabled: true,
        }),
      }),
    );
    expect((await sync.getFullState()).settings).toEqual([
      expect.objectContaining({
        id: "global",
        teams_enabled: true,
        managed_extensions_enabled: true,
      }),
    ]);
    expect(await settings.get()).toEqual({
      teams_enabled: true,
      managed_extensions_enabled: true,
      sessions_widget_enabled: false,
    });
    unsubscribe();
  } finally {
    await connection.close();
  }
});

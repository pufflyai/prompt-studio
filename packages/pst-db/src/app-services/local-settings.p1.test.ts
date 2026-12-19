import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteEnvironmentAppService } from "./environment";
import { createSqliteSettingsAppService } from "./settings";

test("host settings retain creation identity and isolated device values", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const settings = createSqliteSettingsAppService(connection.db);
    expect(await settings.getStored()).toBeNull();
    const first = await settings.get();
    expect(first).toMatchObject({
      notifications_enabled: false,
      machine_tokens_enabled: false,
      max_concurrent_sessions: null,
    });
    const updated = await settings.update({ notifications_enabled: true, max_concurrent_sessions: 3 });
    expect(updated).toMatchObject({
      created_at: first.created_at,
      notifications_enabled: true,
      max_concurrent_sessions: 3,
    });
    expect((await settings.update({ max_concurrent_sessions: null })).max_concurrent_sessions).toBeNull();
    const environment = createSqliteEnvironmentAppService(connection.db);
    const [a, b] = await Promise.all([environment.get(), environment.get()]);
    expect(a).toEqual(b);
    expect(await createSqliteEnvironmentAppService(connection.db).get()).toEqual(a);
  } finally {
    connection.close();
  }
});

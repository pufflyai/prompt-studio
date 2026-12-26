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
      teams_enabled: false,
    });
    const updated = await settings.update({ teams_enabled: true, managed_extensions_enabled: true });
    expect(updated).toMatchObject({
      created_at: first.created_at,
      teams_enabled: true,
      managed_extensions_enabled: true,
    });
    expect((await settings.update({ teams_enabled: false })).teams_enabled).toBe(false);
    const environment = createSqliteEnvironmentAppService(connection.db);
    const [a, b] = await Promise.all([environment.get(), environment.get()]);
    expect(a).toEqual(b);
    expect(await createSqliteEnvironmentAppService(connection.db).get()).toEqual(a);
  } finally {
    connection.close();
  }
});

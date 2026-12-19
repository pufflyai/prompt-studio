import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqliteCredentialsAppService, globalCredentialKey, sharedCredentialKey } from "./credentials";

test("saved sign-ins preserve exact origin, project overrides and separate shared/global slots", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    createSqliteCoreServices(connection.db).projects.create({ id: "p", name: "Project" });
    const service = createSqliteCredentialsAppService(connection.db);
    const key = { projectId: "p", extensionId: "example.tool", contributionId: "api" };
    const origin = "https://example.test";
    await service.upsert({
      ...sharedCredentialKey(key, origin),
      provider: origin,
      authType: "oauth",
      secretRef: "shared",
    });
    expect((await service.resolve(key, origin))?.secret_ref).toBe("shared");
    expect(await service.resolve(key, "https://other.test")).toBeNull();
    await service.upsert({ ...key, provider: "https://other.test", authType: "bearer", secretRef: "override" });
    expect(await service.resolve(key, origin)).toBeNull();
    await service.remove(key);
    await service.upsert({ ...globalCredentialKey(key), provider: origin, authType: "oauth", secretRef: "global" });
    expect(await service.listSavedSignIns()).toEqual(
      expect.arrayContaining([
        { extensionId: key.extensionId, origin, connectionId: "api", signInScope: "shared" },
        { extensionId: key.extensionId, origin, connectionId: "api", signInScope: "global" },
      ]),
    );
    await service.upsert({
      ...key,
      provider: origin,
      authType: "oauth",
      secretRef: "expired",
      expiresAt: "2000-01-01T00:00:00.000Z",
    });
    expect(await service.resolve(key, origin)).toBeNull();
  } finally {
    connection.close();
  }
});

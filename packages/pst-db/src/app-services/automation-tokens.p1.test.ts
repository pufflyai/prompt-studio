import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqlitePreferencesService } from "../sqlite-services/local-state";
import { createSqliteAutomationTokensAppService } from "./automation-tokens";

test("machine token metadata has stable ownership, scoped lookup and irreversible revocation", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    createSqliteCoreServices(connection.db).projects.create({ id: "p", name: "Project" });
    const service = createSqliteAutomationTokensAppService(connection.db);
    const created = await service.createToken({
      name: "Build",
      createdBy: "person",
      tokenId: "token",
      tokenPrefix: "prefix",
      tokenDigest: "digest",
      projectId: "p",
      commandScopes: ["tools.build"],
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    expect(created.principal.id).toBe("token:token");
    expect(await service.getToken("token")).toEqual(created);
    expect(await service.listTokens("elsewhere")).toEqual([]);
    createSqlitePreferencesService(connection.db).set(
      { scope: "project", scope_id: "p", project_id: "p", key: "automation-token-owner:token" },
      "released:original",
    );
    expect((await service.getToken("token"))?.principal.id).toBe("released:original");
    expect((await service.listTokens("p"))[0]?.principal.id).toBe("released:original");
    await service.markTokenUsed("token");
    expect((await service.getToken("token"))?.token.last_used_at).not.toBeNull();
    const revoked = await service.revokeToken("token");
    expect(revoked?.revoked_at).not.toBeNull();
    expect(await service.revokeToken("token")).toEqual(revoked);
  } finally {
    connection.close();
  }
});

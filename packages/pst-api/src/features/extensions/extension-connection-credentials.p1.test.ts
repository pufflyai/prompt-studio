import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { credentials, preferences } from "pst-db";
import { credentials as sqliteCredentials } from "pst-db/sqlite";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createMemoryConnectionSecretStore } from "./connection-secret-store";
import { type OpenConnections, openLegacyConnections, testConnectionStore } from "./connection-store.test-fixture";
import { createExtensionConnectionService, type ExtensionConnectionServiceDeps } from "./extension-connection-service";
import { contribution } from "./extension-connection-service.test-fixture";

const preference = (projectId: string) => ({
  projectId,
  scope: "project",
  scopeId: projectId,
  extensionId: "example.shared-credential",
  key: `connection:${contribution.id}`,
});
const projectPreferences = async (store: Awaited<ReturnType<OpenConnections>>) => {
  if (!("state" in store)) return store.db.select().from(preferences);
  const rows = [];
  for (const projectId of ["first", "second"]) {
    let after: string | undefined;
    do {
      const page = await store.state.core.preferences.queryProject({ projectId, limit: 10, after });
      rows.push(...page.rows);
      after = page.next ?? undefined;
    } while (after);
  }
  return rows;
};

const setup = async (
  store: Awaited<ReturnType<OpenConnections>>,
  isExtensionInstalled?: ExtensionConnectionServiceDeps["isExtensionInstalled"],
) => {
  for (const id of ["first", "second"]) await store.projects.create({ id, name: id });
  const received: string[] = [];
  let status = 200;
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      received.push(request.headers.get("authorization")!);
      return Response.json({ ok: status === 200 }, { status });
    },
  });
  const secrets = createMemoryConnectionSecretStore();
  const connections = createExtensionConnectionService({
    connectionsDBService: store.connectionsDB,
    secretStore: secrets,
    getContribution: async () => contribution,
    isExtensionInstalled,
  });
  const key = (projectId: string) => ({
    projectId,
    extensionId: "example.shared-credential",
    connectionId: contribution.id,
  });
  const configure = (projectId: string, secret?: string) =>
    connections.configure({ ...key(projectId), baseUrl: server.url.origin, secret });
  const request = (projectId: string) =>
    connections.request({ ...key(projectId), input: { method: "GET", path: "/v1/workspaces" } });
  return {
    store,
    server,
    secrets,
    connections,
    key,
    configure,
    request,
    received,
    setStatus: (next: number) => {
      status = next;
    },
    cleanup: async () => {
      server.stop(true);
      await store.close();
    },
  };
};

testConnectionStore(
  "one device sign-in serves matching providers in multiple projects without exposing credentials in project preferences",
  async (open) => {
    const f = await setup(await open());
    try {
      await f.configure("first", "global-canary");
      const configured = await f.configure("second");
      expect(configured.configured).toBe(true);
      await f.request("second");
      expect(f.received.at(-1)).toBe("Bearer global-canary");
      expect(JSON.stringify(await f.connections.list("second"))).not.toContain("global-canary");
      const rows = await projectPreferences(f.store);
      expect(rows.filter((row) => row.key === preference("first").key)).toHaveLength(2);
      expect(JSON.stringify(rows)).not.toContain("global-canary");
      expect(JSON.stringify(rows)).not.toContain("secret_ref");
      expect(JSON.stringify(rows)).not.toContain("secretRef");
      expect(await f.secrets.listRefs()).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  },
);

testConnectionStore("deleting one project preserves the device sign-in used by another project", async (open) => {
  const f = await setup(await open());
  try {
    await f.configure("first", "retained-canary");
    await f.configure("second");
    const cleanup = await f.connections.prepareProjectRemoval("first");
    await f.store.projects.hardDelete("first");
    await cleanup();
    await f.connections.reconcile();
    await f.request("second");
    expect(f.received.at(-1)).toBe("Bearer retained-canary");
    expect(await f.secrets.listRefs()).toHaveLength(1);
  } finally {
    await f.cleanup();
  }
});

testConnectionStore("a device credential cannot be reused for a different provider origin", async (open) => {
  const f = await setup(await open());
  try {
    await f.configure("first", "origin-canary");
    await expectRejection(
      f.connections.configure({ ...f.key("second"), baseUrl: "https://other-provider.example.test" }),
    ).toThrow();
    expect(f.received).toHaveLength(0);
    await f.request("first");
    expect(f.received.at(-1)).toBe("Bearer origin-canary");
  } finally {
    await f.cleanup();
  }
});

testConnectionStore(
  "project-specific credentials override the device sign-in until explicitly switched or removed",
  async (open) => {
    const f = await setup(await open());
    try {
      await f.configure("first", "global-canary");
      await f.connections.configure({
        ...f.key("second"),
        baseUrl: f.server.url.origin,
        secret: "project-canary",
        credentialScope: "project",
      });
      await f.request("first");
      expect(f.received.at(-1)).toBe("Bearer global-canary");
      await f.request("second");
      expect(f.received.at(-1)).toBe("Bearer project-canary");
      await f.connections.configure({
        ...f.key("second"),
        baseUrl: f.server.url.origin,
        credentialScope: "all-projects",
      });
      await f.request("second");
      expect(f.received.at(-1)).toBe("Bearer global-canary");
      expect(await f.secrets.listRefs()).toHaveLength(1);
      await f.connections.remove({ ...f.key("first"), credentialScope: "all-projects" });
      await expectRejection(f.request("second")).toThrow("credential is not configured");
      expect(await f.secrets.listRefs()).toHaveLength(0);
    } finally {
      await f.cleanup();
    }
  },
);

testConnectionStore(
  "revoking a shared sign-in preserves the same-origin project's own connection and credential",
  async (open) => {
    const f = await setup(await open());
    try {
      await f.configure("first", "shared-canary");
      await f.connections.configure({
        ...f.key("second"),
        baseUrl: f.server.url.origin,
        secret: "project-canary",
        credentialScope: "project",
      });
      await f.request("first");
      await f.request("second");
      const before = await f.connections.list("second");
      expect((await f.connections.list("first"))[0]?.lastCheck).toMatchObject({ ok: true, status: 200 });
      await f.connections.remove({ ...f.key("second"), credentialScope: "all-projects" });
      expect(await f.connections.list("second")).toEqual(before);
      await f.request("second");
      expect(f.received).toEqual(["Bearer shared-canary", "Bearer project-canary", "Bearer project-canary"]);
      expect((await f.connections.list("first"))[0]).toMatchObject({ configured: false, lastCheck: null });
      await expectRejection(f.request("first")).toThrow("credential is not configured");
      expect(await f.secrets.listRefs()).toHaveLength(1);
    } finally {
      await f.cleanup();
    }
  },
);

testConnectionStore("a changed shared provider URL cannot receive an existing device credential", async (open) => {
  const f = await setup(await open());
  const captured: string[] = [];
  const other = Bun.serve({
    port: 0,
    fetch: (request) => {
      captured.push(request.headers.get("authorization") ?? "none");
      return Response.json({ ok: true });
    },
  });
  try {
    await f.configure("first", "origin-canary");
    await f.configure("second");
    if ("state" in f.store) {
      const prefs = f.store.state.core.preferences;
      const key = preference("second");
      const row = await prefs.get(key);
      if (!row?.value || typeof row.value !== "object" || Array.isArray(row.value))
        throw new Error("Missing connection configuration");
      await prefs.set({ ...key, sync: row.sync, value: { ...row.value, base_url: other.url.origin } });
    } else {
      const [row] = await f.store.db.select().from(preferences).where(eq(preferences.scope_id, "second"));
      await f.store.db
        .update(preferences)
        .set({ value: { ...(row.value as object), base_url: other.url.origin } })
        .where(eq(preferences.scope_id, "second"));
    }
    await expectRejection(f.request("second")).toThrow("credential is not configured");
    expect(captured).toHaveLength(0);
  } finally {
    other.stop(true);
    await f.cleanup();
  }
});

testConnectionStore("an expired project sign-in does not silently switch to a device account", async (open) => {
  const f = await setup(await open());
  try {
    await f.configure("first", "global-canary");
    await f.connections.configure({
      ...f.key("second"),
      baseUrl: f.server.url.origin,
      secret: "project-canary",
      credentialScope: "project",
    });
    const scoped = await f.store.connectionsDB.credentials.get({
      projectId: "second",
      extensionId: "example.shared-credential",
      contributionId: contribution.id,
    });
    const expired = { expires_at: "2000-01-01T00:00:00.000Z" };
    if ("state" in f.store) {
      f.store.state.connection.db
        .update(sqliteCredentials)
        .set(expired)
        .where(eq(sqliteCredentials.id, scoped!.id))
        .run();
    } else {
      await f.store.db.update(credentials).set(expired).where(eq(credentials.id, scoped!.id));
    }
    await expectRejection(f.request("second")).toThrow("credential is not configured");
    await expectRejection(f.configure("second")).toThrow("credential is required");
    await f.request("first");
    expect(f.received.at(-1)).toBe("Bearer global-canary");
  } finally {
    await f.cleanup();
  }
});

// The legacy purge deletes connection preferences. SQLite defers them to the credential owner.
test("uninstall cleanup discovers scoped credentials after project configuration has been purged", async () => {
  const store = await openLegacyConnections();
  const f = await setup(store);
  try {
    const {
      createInstalledExtensionSourcesDBService,
      createExtensionInstancesDBService,
      createExtensionUserDataDBService,
    } = await import("pst-db");
    const source = await createInstalledExtensionSourcesDBService(store.db).register({
      install_name: "shared-credential",
      extension_id: "example.shared-credential",
      display_name: "Credential owner",
      source_kind: "local_path",
      source_path: "/credential-owner",
    });
    const instance = await createExtensionInstancesDBService(store.db).create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: "first",
    });
    await f.connections.configure({
      ...f.key("first"),
      baseUrl: f.server.url.origin,
      secret: "scoped-canary",
      credentialScope: "project",
    });
    await f.configure("second", "global-canary");
    await createExtensionUserDataDBService(store.db).deleteForInstance(instance.id);
    await f.connections.removeExtension("first", "example.shared-credential");
    await f.connections.reconcile();
    expect(
      await f.store.connectionsDB.credentials.get({
        projectId: "first",
        extensionId: "example.shared-credential",
        contributionId: contribution.id,
      }),
    ).toBeNull();
    expect(await f.secrets.listRefs()).toHaveLength(1);
    await f.request("second");
    expect(f.received.at(-1)).toBe("Bearer global-canary");
  } finally {
    await f.cleanup();
  }
});

testConnectionStore(
  "startup reconciliation removes orphan project credentials while preserving an installed provider and shared sign-in",
  async (open) => {
    const f = await setup(await open(), async (projectId) => projectId === "second");
    try {
      await f.connections.configure({
        ...f.key("first"),
        baseUrl: f.server.url.origin,
        secret: "orphan-canary",
        credentialScope: "project",
      });
      await f.configure("second", "global-canary");
      if ("state" in f.store) await f.store.state.core.preferences.remove(preference("first"));
      else await f.store.db.delete(preferences).where(eq(preferences.project_id, "first"));
      await f.connections.reconcile();
      expect(
        await f.store.connectionsDB.credentials.get({
          projectId: "first",
          extensionId: "example.shared-credential",
          contributionId: contribution.id,
        }),
      ).toBeNull();
      expect(await f.secrets.listRefs()).toHaveLength(1);
      await f.request("second");
      expect(f.received.at(-1)).toBe("Bearer global-canary");
      await f.connections.removeExtension("second", "example.shared-credential");
      await f.request("second");
      expect(f.received.at(-1)).toBe("Bearer global-canary");
    } finally {
      await f.cleanup();
    }
  },
);

testConnectionStore("two shared sign-ins at different origins keep each project's credential", async (open) => {
  const f = await setup(await open());
  const otherReceived: string[] = [];
  const other = Bun.serve({
    port: 0,
    fetch: (request) => {
      otherReceived.push(request.headers.get("authorization")!);
      return Response.json({ ok: true });
    },
  });
  try {
    await f.configure("first", "first-origin");
    await f.connections.configure({ ...f.key("second"), baseUrl: other.url.origin, secret: "second-origin" });
    await f.request("first");
    await f.request("second");
    expect(f.received).toEqual(["Bearer first-origin"]);
    expect(otherReceived).toEqual(["Bearer second-origin"]);
    expect(await f.secrets.listRefs()).toHaveLength(2);
    await f.connections.remove(f.key("first"));
    await f.connections.remove({
      ...f.key("first"),
      credentialScope: "all-projects",
      origin: f.server.url.origin,
    });
    await expectRejection(f.configure("first")).toThrow("credential is required");
    await f.request("second");
    expect(otherReceived).toEqual(["Bearer second-origin", "Bearer second-origin"]);
    expect(await f.secrets.listRefs()).toHaveLength(1);
    await f.connections.remove({ ...f.key("second"), credentialScope: "all-projects" });
    expect(await f.secrets.listRefs()).toEqual([]);
  } finally {
    other.stop(true);
    await f.cleanup();
  }
});

testConnectionStore("projects using a shared sign-in retain their own connection health", async (open) => {
  const f = await setup(await open());
  try {
    await f.configure("first", "shared-health");
    await f.configure("second");
    await f.request("first");
    f.setStatus(403);
    await f.request("second");
    expect((await f.connections.list("first"))[0]?.lastCheck).toMatchObject({ ok: true, status: 200 });
    expect((await f.connections.list("second"))[0]?.lastCheck).toMatchObject({ ok: false, status: 403 });

    f.setStatus(200);
    await f.request("second");
    expect((await f.connections.list("second"))[0]?.lastCheck).toMatchObject({ ok: true, status: 200 });
    await f.configure("first", "rotated-credential");
    expect((await f.connections.list("second"))[0]).toMatchObject({ configured: true, lastCheck: null });
    await f.request("second");
    expect(f.received.at(-1)).toBe("Bearer rotated-credential");
    expect((await f.connections.list("second"))[0]?.lastCheck).toMatchObject({ ok: true, status: 200 });
    expect(await f.secrets.listRefs()).toHaveLength(1);
  } finally {
    await f.cleanup();
  }
});

testConnectionStore("a detached sign-in ignores another contribution with a longer matching ID", async (open) => {
  const f = await setup(await open());
  const received: string[] = [];
  const other = Bun.serve({
    port: 0,
    fetch: (request) => {
      received.push(request.headers.get("authorization")!);
      return Response.json({ ok: true });
    },
  });
  try {
    const primary = f.key("first");
    const neighbor = { ...primary, connectionId: `${primary.connectionId}:neighbor%2Fescaped` };
    await f.configure("first", "primary-credential");
    await f.connections.configure({ ...neighbor, baseUrl: other.url.origin, secret: "neighbor-credential" });
    await f.connections.remove(primary);
    await f.connections.remove({ ...primary, credentialScope: "all-projects" });
    await expectRejection(f.configure("first")).toThrow("credential is required");
    await f.connections.request({ ...neighbor, input: { method: "GET", path: "/v1/workspaces" } });
    expect(received).toEqual(["Bearer neighbor-credential"]);
    expect(await f.secrets.listRefs()).toHaveLength(1);
  } finally {
    other.stop(true);
    await f.cleanup();
  }
});

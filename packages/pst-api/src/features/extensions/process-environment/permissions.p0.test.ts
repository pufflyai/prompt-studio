import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expectRejection } from "../../../test-utils/expect-rejection";
import {
  createProcessEnvironmentPermissions,
  type ProcessEnvironmentLease,
  type ProcessEnvironmentSource,
} from "./permissions";

const startLease = (lease: ProcessEnvironmentLease, stop: (reason: unknown) => Promise<void>) =>
  lease.start(() => ({ value: undefined, stop }));

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "process-environment-permissions-"));
  roots.push(root);
  const sources = new Map<string, ProcessEnvironmentSource>();
  const source = (hash: string, requested = ["ANTHROPIC_API_KEY", "GH_TOKEN"]): ProcessEnvironmentSource => ({
    extension_id: "acme.agent",
    source_path: "/extensions/agent",
    source_hash: hash,
    manifest_json: { pstdio: { processEnvironment: requested } },
  });
  sources.set("project-1", source("hash-1"));
  const path = join(root, "state", "extension-process-environment.json");
  const stored = new Map<string, string>();
  const create = (remove = (name: string) => stored.delete(name), refuse?: string) =>
    createProcessEnvironmentPermissions({
      path,
      secrets: {
        get: async (name) => stored.get(name) ?? null,
        set: async (name, value) => {
          if (value === refuse) throw new Error("locked");
          stored.set(name, value);
        },
        delete: async (name) => remove(name),
      },
      findSource: async (projectId, extensionId) => (extensionId === "acme.agent" ? sources.get(projectId) : undefined),
    });
  return { path, sources, source, create, stored, permissions: create() };
};

test("legacy grants keep their declared names and approval identity across restart", async () => {
  const { permissions, create, source, sources } = setup();
  const names = ["PST_API_TOKEN", "GH_TOKEN"];
  const installed = source("hash-1", names);
  sources.set("project-1", installed);
  const { sourceIdentity } = await permissions.read("project-1", installed.extension_id);
  await permissions.grant("project-1", installed.extension_id, { sourceIdentity, names });
  const restarted = create();
  expect(await restarted.read("project-1", installed.extension_id)).toMatchObject({
    requested: names,
    sourceIdentity,
    stale: false,
  });
  const lease = await restarted.authorize("project-1", installed, names);
  lease.release();
});

describe("saved environment credentials", () => {
  test("removing one credential never exposes a launch value or drops another credential", async () => {
    const { permissions, stored, create, source } = setup();
    const project = "project-1";
    const id = "acme.agent";
    const { sourceIdentity } = await permissions.read(project, id);
    const edit = (credentials: Record<string, string | null>) =>
      permissions.grant(project, id, { names: Object.keys(credentials), sourceIdentity, credentials });
    await edit({ GH_TOKEN: "first", ANTHROPIC_API_KEY: "second" });
    await edit({ GH_TOKEN: null, ANTHROPIC_API_KEY: "third" });
    expect([...stored.values()]).toEqual(["third"]);
    await expect(create().authorize(project, source("hash-1"), ["GH_TOKEN"])).rejects.toThrow("not granted");
    expect(await create().read(project, id)).toMatchObject({
      storedNames: ["ANTHROPIC_API_KEY"],
      granted: ["ANTHROPIC_API_KEY"],
    });
    await edit({ ANTHROPIC_API_KEY: null });
    expect(stored.size).toBe(0);
    expect(await create().read(project, id)).toMatchObject({ storedNames: [], granted: [], stale: false });
  });

  test("concurrent saves and removals affect only the submitted credentials", async () => {
    const { permissions, stored } = setup();
    const project = "project-1";
    const id = "acme.agent";
    const { sourceIdentity } = await permissions.read(project, id);
    const change = (name: string, value: string | null) =>
      permissions.grant(project, id, { names: [name], sourceIdentity, credentials: { [name]: value } });
    await change("GH_TOKEN", "old");
    await Promise.all([change("ANTHROPIC_API_KEY", "new"), change("GH_TOKEN", null)]);
    expect([...stored.values()]).toEqual(["new"]);
    expect((await permissions.read(project, id)).granted).toEqual(["ANTHROPIC_API_KEY"]);
    await Promise.all([change("ANTHROPIC_API_KEY", null), change("GH_TOKEN", null)]);
    expect((await permissions.read(project, id)).granted).toEqual([]);
  });

  test("credential edits preserve other current names and never restore revoked or stale access", async () => {
    const { permissions, stored, sources, source, create } = setup();
    const project = "project-1";
    const id = "acme.agent";
    const { sourceIdentity } = await permissions.read(project, id);
    const save = (name: string, value: string) =>
      permissions.grant(project, id, {
        names: [name],
        sourceIdentity,
        credentials: { [name]: value },
      });
    await Promise.all([save("GH_TOKEN", "first"), save("ANTHROPIC_API_KEY", "second")]);
    await save("GH_TOKEN", "rotated");
    expect([...stored.values()].sort()).toEqual(["rotated", "second"]);
    const lease = await create().authorize(project, source("hash-1"), ["GH_TOKEN"]);
    expect(await lease.readCredentials()).toEqual({ GH_TOKEN: "rotated" });
    lease.release();
    await permissions.revoke(project, id);
    expect(stored.size).toBe(0);
    expect((await save("GH_TOKEN", "new")).granted).toEqual(["GH_TOKEN"]);
    sources.set(project, source("hash-2"));
    expect((await permissions.read(project, id)).storedNames).toEqual([]);
    const current = await permissions.read(project, id);
    await permissions.grant(project, id, { names: ["GH_TOKEN"], sourceIdentity: current.sourceIdentity });
    expect(stored.size).toBe(0);
  });

  test("switching the enabled source during a credential read invalidates the lease", async () => {
    const { permissions, sources, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", {
      names: ["GH_TOKEN"],
      credentials: { GH_TOKEN: "saved" },
      sourceIdentity,
    });
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    const pending = lease.readCredentials();
    sources.set("project-1", source("hash-2"));
    await expect(pending).rejects.toMatchObject({ code: "process_environment_source_changed" });
    expect(() => startLease(lease, async () => {})).toThrow();
    lease.release();
  });

  test("rejected secret writes leave no new credential in the store", async () => {
    const { path, stored, permissions } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    const save = (name: string) =>
      permissions.grant("project-1", "acme.agent", {
        names: ["GH_TOKEN"],
        sourceIdentity,
        credentials: { [name]: "private" },
      });
    await expect(save("UNDISCLOSED")).rejects.toThrow("Only selected names");
    mkdirSync(path, { recursive: true });
    await expect(save("GH_TOKEN")).rejects.toThrow();
    expect(stored.size).toBe(0);
    expect((await permissions.read("project-1", "acme.agent")).granted).toEqual([]);
  });

  test("revocation denies access immediately and retries failed credential deletion after restart", async () => {
    const { create, stored, source } = setup();
    let attempts = 0;
    const permissions = create(() => {
      attempts++;
      throw new Error("locked");
    });
    const project = "project-1";
    const id = "acme.agent";
    const { sourceIdentity } = await permissions.read(project, id);
    const credentials = { GH_TOKEN: "one", ANTHROPIC_API_KEY: "two" };
    await permissions.grant(project, id, { names: Object.keys(credentials), sourceIdentity, credentials });
    await permissions.revoke(project, id);
    expect(attempts).toBe(2);
    await expect(permissions.authorize(project, source("hash-1"), ["GH_TOKEN"])).rejects.toThrow("not granted");
    expect((await create().read(project, id)).storedNames).toEqual([]);
    expect(stored.size).toBe(0);
  });

  test("credential files fail closed in a names-only host and rollback retries on startup", async () => {
    const { path, create, stored } = setup();
    const permissions = create(() => {
      throw new Error("locked");
    }, "second");
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    const credentials = { GH_TOKEN: "first", ANTHROPIC_API_KEY: "second" };
    await expect(
      permissions.grant("project-1", "acme.agent", {
        names: Object.keys(credentials),
        sourceIdentity,
        credentials,
      }),
    ).rejects.toThrow();
    expect(stored.size).toBe(1);
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(2);
    expect((await create().read("project-1", "acme.agent")).granted).toEqual([]);
    expect(stored.size).toBe(0);
  });

  test("adding a credential leaves existing children and unrelated permissions intact", async () => {
    const { path, permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    const grant = (name: string, credentials?: Record<string, string>) =>
      permissions.grant("project-1", "acme.agent", { names: [name], sourceIdentity, credentials });
    await grant("GH_TOKEN");
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(1);
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    let stopped = false;
    startLease(lease, async () => {
      stopped = true;
    });
    await grant("ANTHROPIC_API_KEY", { ANTHROPIC_API_KEY: "new" });
    expect(stopped).toBe(false);
    await grant("ANTHROPIC_API_KEY", { ANTHROPIC_API_KEY: "replacement" });
    expect(stopped).toBe(false);
    expect(JSON.parse(readFileSync(path, "utf8")).version).toBe(2);
    await expect(grant("GH_TOKEN", {})).rejects.toThrow();
    expect((await permissions.read("project-1", "acme.agent")).storedNames).toEqual(["ANTHROPIC_API_KEY"]);
    await grant("GH_TOKEN", { GH_TOKEN: "rotated" });
    expect(stopped).toBe(true);
    lease.release();
  });

  test("removing a project retires only that project's credentials even after its sources disappear", async () => {
    const { permissions, sources, source, stored } = setup();
    sources.set("project-2", source("hash-1"));
    for (const project of ["project-1", "project-2"]) {
      const { sourceIdentity } = await permissions.read(project, "acme.agent");
      await permissions.grant(project, "acme.agent", {
        names: ["GH_TOKEN"],
        sourceIdentity,
        credentials: { GH_TOKEN: project },
      });
    }
    sources.delete("project-1");
    await permissions.revokeProject("project-1");
    expect([...stored.values()]).toEqual(["project-2"]);
  });

  test("restart retries cleanup after a failed stop during project deletion", async () => {
    const { permissions, create, source, sources, stored } = setup();
    const id = "acme.agent";
    const project = "project-1";
    const { sourceIdentity } = await permissions.read(project, id);
    await permissions.grant(project, id, { names: ["GH_TOKEN"], credentials: { GH_TOKEN: "private" }, sourceIdentity });
    const lease = await permissions.authorize(project, source("hash-1"), ["GH_TOKEN"]);
    startLease(lease, async () => {
      throw new Error("stop failed");
    });
    sources.delete(project);
    await expect(permissions.revokeProject(project)).rejects.toThrow("Could not stop");
    lease.release();
    expect(stored.size).toBe(1);
    await create().reconcile(async (id) => sources.has(id));
    expect(stored.size).toBe(0);
  });

  test("lost credential store entries fail closed with the unavailable code", async () => {
    const { permissions, stored, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", {
      names: ["GH_TOKEN"],
      sourceIdentity,
      credentials: { GH_TOKEN: "saved" },
    });
    stored.clear();
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    await expect(lease.readCredentials()).rejects.toMatchObject({ code: "process_environment_unavailable" });
    lease.release();
  });
});

describe("process environment permissions", () => {
  test("a source starts with requested names and no grant", async () => {
    const { permissions } = setup();

    expect(await permissions.read("project-1", "acme.agent")).toMatchObject({
      requested: ["ANTHROPIC_API_KEY", "GH_TOKEN"],
      granted: [],
      stale: false,
    });
  });

  test("granting stores names for the observed source and project, never values, and survives a restart", async () => {
    const { permissions, path, create } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");

    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });

    expect(await create().read("project-1", "acme.agent")).toMatchObject({ granted: ["GH_TOKEN"], stale: false });
    const stored = readFileSync(path, "utf8");
    expect(stored).toContain("GH_TOKEN");
    expect(stored).toContain(sourceIdentity);
    expect(stored).not.toContain("hash-1");
  });

  test("a grant applies only to the project it was given for", async () => {
    const { permissions, sources, source } = setup();
    sources.set("project-2", source("hash-1"));
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });

    expect((await permissions.read("project-2", "acme.agent")).granted).toEqual([]);
    await expectRejection(permissions.authorize("project-2", source("hash-1"), ["GH_TOKEN"])).toMatchObject({
      code: "process_environment_not_granted",
    });
  });

  test("a grant can only choose requested names", async () => {
    const { permissions } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");

    await expectRejection(
      permissions.grant("project-1", "acme.agent", { names: ["OPENAI_API_KEY"], sourceIdentity }),
    ).toMatchObject({ code: "process_environment_not_requested" });
  });

  test("a grant made against source the person no longer sees is rejected", async () => {
    const { permissions, sources, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    sources.set("project-1", source("hash-2"));

    await expectRejection(
      permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity }),
    ).toMatchObject({ code: "process_environment_source_changed" });
  });

  test("changed source content invalidates its grant until the person allows it again", async () => {
    const { permissions, sources, source } = setup();
    const before = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity: before.sourceIdentity });
    sources.set("project-1", source("hash-2"));

    const after = await permissions.read("project-1", "acme.agent");
    expect(after).toMatchObject({ granted: [], stale: true });
    expect(after.sourceIdentity).not.toBe(before.sourceIdentity);
    await expectRejection(permissions.authorize("project-1", source("hash-2"), ["GH_TOKEN"])).toMatchObject({
      code: "process_environment_not_granted",
    });
    // A command still running on the retired generation cannot use the old grant either.
    await expectRejection(permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"])).toMatchObject({
      code: "process_environment_not_granted",
    });
  });

  test("starting a child requires every requested name to be declared and granted", async () => {
    const { permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });

    expect(await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"])).toBeDefined();
    await expectRejection(
      permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN", "ANTHROPIC_API_KEY"]),
    ).toMatchObject({
      code: "process_environment_not_granted",
      message: expect.stringContaining("ANTHROPIC_API_KEY"),
    });
    await expectRejection(permissions.authorize("project-1", source("hash-1"), ["OPENAI_API_KEY"])).toMatchObject({
      code: "process_environment_not_requested",
    });
  });

  test("revoking stops the children using the grant before retiring it", async () => {
    const { permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    const events: string[] = [];
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    startLease(lease, async () => {
      events.push(`stopped while granted: ${(await permissions.read("project-1", "acme.agent")).granted.length > 0}`);
    });

    await permissions.revoke("project-1", "acme.agent");

    expect(events).toEqual(["stopped while granted: true"]);
    expect((await permissions.read("project-1", "acme.agent")).granted).toEqual([]);
    await expectRejection(permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"])).toMatchObject({
      code: "process_environment_not_granted",
    });
  });

  test("a retired lease refuses to start any process", async () => {
    const { permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    await permissions.revoke("project-1", "acme.agent");
    let started = false;
    expect(() =>
      lease.start(() => {
        started = true;
        return { value: undefined, stop: async () => {} };
      }),
    ).toThrow("revoked");
    expect(started).toBe(false);
    lease.releaseUnused();
  });

  test("a revocation that finishes while a child is being authorized refuses that child", async () => {
    const { path, sources } = setup();
    const lookup = Promise.withResolvers<void>();
    const permissions = createProcessEnvironmentPermissions({
      path,
      findSource: async (projectId, _extensionId, enabledOnly) => {
        // Hold the process's enabled-source lookup until the revocation is done.
        if (enabledOnly) await lookup.promise;
        return sources.get(projectId);
      },
    });
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    const authorizing = permissions.authorize("project-1", sources.get("project-1")!, ["GH_TOKEN"]);
    await permissions.revoke("project-1", "acme.agent");
    lookup.resolve();
    await expectRejection(authorizing).toMatchObject({ code: "process_environment_not_granted" });
  });

  test("a grant made while a revocation is stopping children waits, so no child starts in between", async () => {
    const { permissions, sources } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    const lease = await permissions.authorize("project-1", sources.get("project-1")!, ["GH_TOKEN"]);
    const stopping = Promise.withResolvers<void>();
    startLease(lease, () => stopping.promise);
    const revoking = permissions.revoke("project-1", "acme.agent");
    const granting = permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    await Bun.sleep(10);
    await expectRejection(permissions.authorize("project-1", sources.get("project-1")!, ["GH_TOKEN"])).toMatchObject({
      code: "process_environment_not_granted",
    });
    stopping.resolve();
    await Promise.all([revoking, granting]);
    expect(await permissions.read("project-1", "acme.agent")).toMatchObject({ granted: ["GH_TOKEN"] });
  });

  test("narrowing a grant stops the children that started under the wider grant", async () => {
    const { permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN", "ANTHROPIC_API_KEY"], sourceIdentity });
    let stopped = false;
    const lease = await permissions.authorize("project-1", source("hash-1"), ["ANTHROPIC_API_KEY"]);
    startLease(lease, async () => {
      stopped = true;
    });

    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });

    expect(stopped).toBe(true);
  });

  test("a released child is not stopped by a later revocation", async () => {
    const { permissions, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    let stopped = false;
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    startLease(lease, async () => {
      stopped = true;
    });
    lease.release();

    await permissions.revoke("project-1", "acme.agent");

    expect(stopped).toBe(false);
  });
});

describe("process environment grant persistence", () => {
  test("a grant change that cannot be saved leaves the saved grant in effect", async () => {
    const { permissions, path, create, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    // POSIX refuses the temporary file in a read-only folder; Windows ignores folder modes but
    // refuses to replace a read-only file.
    chmodSync(dirname(path), 0o500);
    chmodSync(path, 0o400);
    const failures: unknown[] = [];
    try {
      for (const change of [
        () =>
          permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN", "ANTHROPIC_API_KEY"], sourceIdentity }),
        () => permissions.revoke("project-1", "acme.agent"),
      ])
        await change().catch((error: unknown) => failures.push(error));
    } finally {
      chmodSync(dirname(path), 0o700);
      chmodSync(path, 0o600);
    }

    expect(failures).toHaveLength(2);
    expect((await permissions.read("project-1", "acme.agent")).granted).toEqual(["GH_TOKEN"]);
    expect((await create().read("project-1", "acme.agent")).granted).toEqual(["GH_TOKEN"]);
    let refused: unknown;
    try {
      await permissions.authorize("project-1", source("hash-1"), ["ANTHROPIC_API_KEY"]);
    } catch (error) {
      refused = error;
    }
    expect(refused).toMatchObject({ code: "process_environment_not_granted" });
  });

  test("an unreadable grant file grants nothing instead of failing every read", async () => {
    const { permissions, path, create } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    writeFileSync(path, "{ torn");

    expect((await create().read("project-1", "acme.agent")).granted).toEqual([]);
  });

  test("a temporary grant file error can be corrected without restarting the permission service", async () => {
    const { permissions, path } = setup();
    mkdirSync(path, { recursive: true });
    const failed = await permissions.read("project-1", "acme.agent").catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(Error);

    rmSync(path, { recursive: true });
    writeFileSync(path, JSON.stringify({ version: 1, grants: [] }));
    expect(await permissions.read("project-1", "acme.agent")).toMatchObject({ granted: [] });
  });

  test("a grant waiting for another change still requires the source the person saw", async () => {
    const { permissions, sources, source } = setup();
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    const stopped = Promise.withResolvers<void>();
    const stopping = Promise.withResolvers<void>();
    const lease = await permissions.authorize("project-1", source("hash-1"), ["GH_TOKEN"]);
    startLease(lease, async () => {
      stopping.resolve();
      await stopped.promise;
    });
    const revoke = permissions.revoke("project-1", "acme.agent");
    await stopping.promise;
    const grant = permissions
      .grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity })
      .catch((error: unknown) => error);
    // The pending stop keeps the change queued until after the source is replaced.
    await Bun.sleep(0);
    sources.set("project-1", source("hash-2"));
    stopped.resolve();

    await revoke;
    expect(await grant).toMatchObject({ code: "process_environment_source_changed" });
    expect(await permissions.read("project-1", "acme.agent")).toMatchObject({ granted: [], stale: false });
  });

  test("reading an extension the project does not have reports it as missing", async () => {
    const { permissions } = setup();

    await expectRejection(permissions.read("project-1", "acme.other")).toMatchObject({
      code: "extension_not_found",
    });
  });
});

describe("process environment grants for host-started processes", () => {
  test("host-started processes get only the grants for their source generation", async () => {
    const { permissions, sources, source } = setup();
    const original = source("hash-1");
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    expect(await permissions.grantedNames("project-1", original)).toEqual([]);
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    expect(await permissions.grantedNames("project-1", original)).toEqual(["GH_TOKEN"]);

    const current = source("hash-2");
    sources.set("project-1", current);
    expect(await permissions.grantedNames("project-1", current)).toEqual([]);
    const observed = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", {
      names: ["GH_TOKEN"],
      sourceIdentity: observed.sourceIdentity,
    });
    expect(await permissions.grantedNames("project-1", current)).toEqual(["GH_TOKEN"]);

    const otherProject = await permissions.grantedNames("project-2", current).catch((error: unknown) => error);
    expect(otherProject).toMatchObject({ code: "process_environment_source_changed" });
    const oldGeneration = await permissions.grantedNames("project-1", original).catch((error: unknown) => error);
    expect(oldGeneration).toMatchObject({ code: "process_environment_source_changed" });
  });

  test("a disabled source keeps visible grant settings without process access", async () => {
    const { path, source } = setup();
    const installed = source("hash-1");
    let enabled = true;
    const permissions = createProcessEnvironmentPermissions({
      path,
      findSource: async (_project, _extension, enabledOnly) => (enabledOnly && !enabled ? undefined : installed),
    });
    const { sourceIdentity } = await permissions.read("project-1", "acme.agent");
    await permissions.grant("project-1", "acme.agent", { names: ["GH_TOKEN"], sourceIdentity });
    enabled = false;

    expect(await permissions.read("project-1", "acme.agent")).toMatchObject({ granted: ["GH_TOKEN"] });
    const result = await permissions.grantedNames("project-1", installed).catch((error: unknown) => error);
    expect(result).toMatchObject({ code: "process_environment_source_changed" });
  });
});

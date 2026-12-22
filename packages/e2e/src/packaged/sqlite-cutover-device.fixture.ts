import { expect } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createClient } from "@pstdio/sdk/client";
import { runTestCommand } from "../scripts/run-test-command";
import { signInDevice } from "./packaged-cloud-device.fixture";
import { legacyFixture, runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { packagedAccountCode } from "./packaged-sync-identity.fixture";
import type { startCutoverCloud } from "./sqlite-cutover-cloud.fixture";

export const cutoverDevice = async (cloud: Awaited<ReturnType<typeof startCutoverCloud>>, registry: string) => {
  const root = await mkdtemp(join(tmpdir(), "pst-packaged-conversion-"));
  const home = join(root, "home");
  const folder = join(root, "project");
  await mkdir(home);
  await mkdir(folder);
  let installedSourcePath: string | undefined;
  let host: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  const stop = async () => {
    if (host) await stopProcess(host.child);
    host = undefined;
  };
  const start = async (engine: "legacy" | "records") => {
    if (host) throw new Error("Device is already running");
    const runtime = await startPackagedServe(
      root,
      {
        NODE_EXTRA_CA_CERTS: cloud.cert,
        PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry}`,
        PSTDIO_HOME: home,
        PSTDIO_DB_PATH: join(home, "pstdio.db"),
        PSTDIO_ACCOUNT_FILE: join(home, "native-account.json"),
        PSTDIO_ACCOUNT_MANAGER_ORIGIN: cloud.origin,
        PSTDIO_EXTENSION_WEBVIEW_BUILDS: "0",
      },
      engine === "legacy" ? legacyFixture : undefined,
    );
    host = runtime;
    const client = createClient({ baseUrl: runtime.baseUrl, token: runtime.descriptor.token });
    const { environmentId } = await client.runtime.environment();
    const post = async (path: string, body: object = {}) => {
      const response = await fetch(`${runtime.baseUrl}/v1/projects/${path}`, {
        method: "POST",
        headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(`${path} (${response.status}): ${JSON.stringify(data).slice(0, 350)}`);
      return data;
    };
    const upgradeFixture = async (projectId: string, ...args: string[]) => {
      await stop();
      await runTestCommand(
        process.execPath,
        ["run", "test:interrupt-upgrade", basename(root), environmentId, projectId, ...args],
        {
          cwd: join(import.meta.dirname, "../../../pst-api"),
          env: {
            ...process.env,
            NODE_EXTRA_CA_CERTS: cloud.cert,
            PSTDIO_HOME: home,
            PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry}`,
            PSTDIO_TEST_UPGRADE_PATH: args.length ? undefined : installedSourcePath,
          },
        },
      );
    };
    return {
      client,
      localItems: (projectId: string, action: "seed" | "check", device: "first" | "second") =>
        upgradeFixture(projectId, action, device),
      environmentId,
      login: () => signInDevice({ client }, cloud.origin, packagedAccountCode(cloud.accountId)),
      async install(projectId: string) {
        const result = (await post(`${projectId}/extensions/install`, {
          source: { kind: "catalog", name: "pstdio.notes" },
        })) as { extension: { id: string; sourcePath: string } };
        installedSourcePath = result.extension.sourcePath;
        return result.extension.id;
      },
      async publication(projectId: string) {
        const response = await fetch(`${runtime.baseUrl}/v1/projects/${projectId}/extension-publications`, {
          headers: runtimeAuthorization(runtime.descriptor),
        });
        expect(response.status).toBe(200);
        const rows = (await response.json()) as {
          recordId: string;
          revision: string;
          value: { revision: string; enabled: boolean; version: string } | null;
        }[];
        return rows.find((row) => row.recordId === "pstdio.notes");
      },
      changePublication: (projectId: string, body: object) => post(`${projectId}/extension-publications`, body),
      async upgrade(projectId: string, instanceId: string) {
        const result = await post(`${projectId}/extensions/${encodeURIComponent(instanceId)}/upgrade`);
        expect(result).toMatchObject({ extension: { version: "2.0.0" } });
      },
      async command(projectId: string, name: string) {
        const data = (await post(`${projectId}/extensions/commands/pstdio.notes.command.${name}/execute`)) as {
          outcome: { ok: boolean; value: unknown };
        };
        expect(data.outcome).toMatchObject({ ok: true });
        return data.outcome.value;
      },
      status: (projectId: string) => client.account.projectSyncStatus(projectId),
      async convert(projectId: string, beforeBridge = false) {
        if (!installedSourcePath) throw new Error("Missing installed extension for cutover");
        await stop();
        // Pre-bridge releases had only in-memory Yjs cursors. Keep all their data intact.
        if (beforeBridge) await rm(join(home, "state", "sync-checkpoints"), { recursive: true });
        await upgradeFixture(projectId);
      },
    };
  };
  return {
    start,
    stop,
    folder,
    async close() {
      await stop();
      await rm(root, { recursive: true, force: true });
    },
  };
};

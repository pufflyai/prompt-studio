import { expect, jest, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createTestApp } from "../../test-utils/create-test-app";
import { streamResourceLive } from "./resource-live-stream";

test("installed resource views discard posting tokens and release the channel after losing membership", async () => {
  const root = mkdtempSync(join(tmpdir(), "live-board-"));
  const app = await createTestApp();
  try {
    const { id: projectId } = await app.deps.projectService.create({ name: "Live" });
    const sourcePath = join(root, "board");
    mkdirSync(sourcePath);
    const manifest = {
      name: "board",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    };
    writeFileSync(join(sourcePath, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
 resourceKinds:[{id:"board",ref:{kind:"resource-kind",id:"board"},resolveMany:{kind:"command",id:"resolve"},authorizeAccess:{kind:"command",id:"allow"},live:{state:{x:"number"},events:{point:{x:"number"}}}}],
 commands:[
 {id:"resolve",title:"Resolve",readOnly:true,ref:{kind:"command",id:"resolve"},run:(_,p)=>p.resources.map(resource=>({resource}))},
 {id:"allow",title:"Check",readOnly:true,ref:{kind:"command",id:"allow"},run:(_,p)=>({allowed:p.resource.id==="shared"||p.operation!=="broadcast"})}
 ]}`,
    );
    await app.deps.extensionService.enableInstalledSourceForProject({
      projectId,
      sourcePath,
      sourceKind: "local_path",
      name: "board",
      installName: "board",
      extensionId: "example.board",
      displayName: "Board",
      manifest,
    });
    let active = true;
    let personId = "human";
    const { deviceId } = app.deps.invocationAuthority.human(projectId);
    app.deps.accountService.projectParticipant = () => async () => (active ? { deviceId, personId } : null);
    let changed!: () => void;
    app.deps.accountService.watch = (cb) => {
      changed = cb;
      return () => {};
    };
    const live = app.deps.nativeDocuments.resources;
    let count = 0;
    live.bind(projectId, async () => {
      count++;
      return {
        available: () => true,
        send: async () => true,
        close: () => {
          count--;
        },
      };
    });
    let ready = Promise.withResolvers<string>();
    const run = (id: string) =>
      streamResourceLive(
        app.deps,
        { project_id: projectId, resource: { projectId, extensionId: "example.board", type: "board", id } },
        {
          aborted: false,
          onAbort: () => {},
          sleep: Bun.sleep,
          write: async (event, data) => {
            if (event === "live_ready") {
              ready.resolve((data as { token: string }).token);
              await new Promise<void>(() => {});
            }
          },
        },
      );
    await run("private");
    const participant = app.deps.accountService.projectParticipant;
    const checking = Promise.withResolvers<AbortSignal | undefined>();
    const pending = Promise.withResolvers<null>();
    app.deps.accountService.projectParticipant = () => async (signal) => {
      checking.resolve(signal);
      return pending.promise;
    };
    jest.useFakeTimers();
    try {
      const stalled = run("shared");
      const signal = await checking.promise;
      jest.advanceTimersByTime(10_000);
      expect(signal?.aborted).toBe(true);
      await stalled;
      expect(count).toBe(0);
    } finally {
      jest.useRealTimers();
      pending.resolve(null);
      app.deps.accountService.projectParticipant = participant;
    }
    expect(count).toBe(0);
    const running = run("shared");
    const token = await Promise.race([
      ready.promise,
      running.then(() => {
        throw new Error("view closed before admission");
      }),
    ]);
    const pulse = { kind: "event", name: "point", value: { x: 1 } } as const;
    expect(await live.publish("unrelated", token, pulse)).toBe("unavailable");
    expect(await live.publish(projectId, token, pulse)).toBe("sent");
    const catalog = app.deps.extensionRuntimeCatalog;
    const before = await catalog.get(projectId);
    catalog.invalidate({ projectId, reason: "webviews_built" });
    expect((await catalog.get(projectId)).runtime).not.toBe(before.runtime);
    await changed();
    expect(await live.publish(projectId, token, pulse)).toBe("sent");
    active = false;
    changed();
    await running;
    await Bun.sleep(1);
    expect(count).toBe(0);
    expect(await live.publish(projectId, token, pulse)).toBe("unavailable");
    active = true;
    ready = Promise.withResolvers<string>();
    const switched = run("shared");
    const replacement = await ready.promise;
    personId = "second-person";
    changed();
    await switched;
    expect(await live.publish(projectId, replacement, pulse)).toBe("unavailable");

    ready = Promise.withResolvers<string>();
    const replaced = run("shared");
    const previous = await ready.promise;
    catalog.invalidate({ projectId, reason: "source_reloaded" });
    await changed();
    await replaced;
    expect(await live.publish(projectId, previous, pulse)).toBe("unavailable");
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});

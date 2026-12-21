import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isProcessAlive } from "pst-paths";
import { exitedWithin } from "./features/extensions/process-group";
import { createTestHarnessRegistry } from "./features/harnesses/test-harness-registry";
import { testProjectHome } from "./test-utils/test-project-home";
import type { EndpointApp } from "./test-utils/test-with-app";

const setup = (handle: EndpointApp, tempRoot: string) => {
  const native = handle.deps.extensionApiMode.storage === "records";
  const writeSessionHookExtension = (extraHook = "") => {
    const root = join(tempRoot, "session-hook-extension");
    mkdirSync(root, { recursive: true });
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "session-hook-extension",
        version: "1.0.0",
        publisher: "pstdio",
        main: "./extension.ts",
        engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
        type: "module",
      }),
    );
    writeFileSync(
      join(root, "extension.ts"),
      `
      const remember = (ctx,id,value) => ${
        native
          ? 'ctx.storage.records.commit({operationId:ctx.storage.records.ids.create(),edits:[{id,kind:"event",replace:value}]})'
          : "ctx.storage.set(id,value)"
      };
      export default {
        ${native ? "storage:{kinds:{event:{}}}," : ""}
        hooks: [
          {
            id: "remember-session-started",
            ref: { kind: "hook", id: "remember-session-started" },
            event: { extensionId: "pstdio", kind: "event", id: "session.started" },
            async run(ctx, event) {
              await remember(ctx,"session.started", {
                eventId: "session.started",
                projectId: event.projectId,
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          {
            id: "remember-session-awaiting-input",
            ref: { kind: "hook", id: "remember-session-awaiting-input" },
            event: { extensionId: "pstdio", kind: "event", id: "session.awaitingInput" },
            async run(ctx, event) {
              await remember(ctx,"session.awaitingInput", {
                eventId: "session.awaitingInput",
                projectId: event.projectId,
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          {
            id: "remember-session-resumed",
            ref: { kind: "hook", id: "remember-session-resumed" },
            event: { extensionId: "pstdio", kind: "event", id: "session.resumed" },
            async run(ctx, event) {
              await remember(ctx,"session.resumed", {
                eventId: "session.resumed",
                projectId: event.projectId,
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          {
            id: "remember-session-failed",
            ref: { kind: "hook", id: "remember-session-failed" },
            event: { extensionId: "pstdio", kind: "event", id: "session.failed" },
            async run(ctx, event) {
              await remember(ctx,"session.failed", {
                eventId: "session.failed",
                projectId: event.projectId,
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          {
            id: "remember-session-completed",
            ref: { kind: "hook", id: "remember-session-completed" },
            event: { extensionId: "pstdio", kind: "event", id: "session.completed" },
            async run(ctx, event) {
              await remember(ctx,\`session.completed:\${event.sessionId}\`, {
                eventId: "session.completed",
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          {
            id: "remember-session-succeeded",
            ref: { kind: "hook", id: "remember-session-succeeded" },
            event: { extensionId: "pstdio", kind: "event", id: "session.succeeded" },
            async run(ctx, event) {
              await remember(ctx,"session.succeeded", {
                eventId: "session.succeeded",
                projectId: event.projectId,
                sessionId: event.sessionId,
                sessionStatus: event.sessionStatus,
              });
            },
          },
          ${extraHook}
        ],
      };
    `,
    );
    return root;
  };

  const waitForStoredEvent = async (extensionInstanceId: string, projectId: string, key: string) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (native) {
        const row = await handle.deps
          .recordsService!.forOwner({ projectId, ownerId: "pstdio.session-hook-extension" })
          .get(key);
        if (row) return row.value;
      } else {
        const row = await handle.deps.extensionStorageService!.getKv(
          { extension_instance_id: extensionInstanceId, scope_type: "project", scope_id: projectId },
          key,
        );
        if (row) return row.value_json;
      }
      await Bun.sleep(20);
    }

    throw new Error(`Session lifecycle hook did not store ${key}`);
  };

  const enableSessionHookExtension = async (projectId: string, extraHook?: string) =>
    handle.deps.extensionService.enableInstalledSourceForProject({
      projectId,
      installName: "session-hook-extension",
      extensionId: "pstdio.session-hook-extension",
      name: "session-hook-extension",
      displayName: "Session Hook Extension",
      version: "1.0.0",
      sourceKind: "local_path",
      sourcePath: writeSessionHookExtension(extraHook),
      manifest: { id: "pstdio.session-hook-extension" },
    });

  return { handle, tempRoot, waitForStoredEvent, enableSessionHookExtension };
};
const testHook = (name: string, run: (fixture: ReturnType<typeof setup>) => Promise<void>) =>
  testProjectHome(name, async ({ open, root }) => {
    const handle = await open({ buildWebviews: false, harnessRegistry: createTestHarnessRegistry([]) });
    try {
      await handle.startupSettled;
      await run(setup(handle, root));
    } finally {
      await handle.close();
    }
  });
describe("session lifecycle extension hooks", () => {
  testHook(
    "dispatches session.completed for every terminal status",
    async ({ handle, enableSessionHookExtension, waitForStoredEvent }) => {
      const project = await handle.deps.projectService.create({ name: "Completed hooks" });
      const enabled = await enableSessionHookExtension(project.id);

      for (const status of ["completed", "failed", "cancelled", "disconnected"] as const) {
        const session = await handle.deps.sessionService.create(
          { project_id: project.id, title: `Ends ${status}`, agent: "test-agent" },
          { emitStartedHook: false },
        );
        await handle.deps.sessionService.transitionStatus(session.id, status, { drainCapacity: false });

        expect(await waitForStoredEvent(enabled.instance.id, project.id, `session.completed:${session.id}`)).toEqual({
          eventId: "session.completed",
          sessionId: session.id,
          sessionStatus: status,
        });
      }
    },
  );

  testHook(
    "dispatches status transition events to enabled extension hooks",
    async ({ handle, enableSessionHookExtension, waitForStoredEvent }) => {
      const project = await handle.deps.projectService.create({ name: "Hooked Project" });
      const enabled = await enableSessionHookExtension(project.id);
      const session = await handle.deps.sessionService.create({
        project_id: project.id,
        title: "Hooked session",
        agent: "test-agent",
      });

      expect(await waitForStoredEvent(enabled.instance.id, project.id, "session.started")).toEqual({
        eventId: "session.started",
        projectId: project.id,
        sessionId: session.id,
        sessionStatus: "in_progress",
      });

      await handle.deps.sessionService.transitionStatus(session.id, "awaiting_input", { drainCapacity: false });

      expect(await waitForStoredEvent(enabled.instance.id, project.id, "session.awaitingInput")).toEqual({
        eventId: "session.awaitingInput",
        projectId: project.id,
        sessionId: session.id,
        sessionStatus: "awaiting_input",
      });

      await handle.deps.sessionService.resume(session.id);

      expect(await waitForStoredEvent(enabled.instance.id, project.id, "session.resumed")).toEqual({
        eventId: "session.resumed",
        projectId: project.id,
        sessionId: session.id,
        sessionStatus: "in_progress",
      });

      await handle.deps.sessionService.transitionStatus(session.id, "failed", { drainCapacity: false });

      expect(await waitForStoredEvent(enabled.instance.id, project.id, "session.failed")).toEqual({
        eventId: "session.failed",
        projectId: project.id,
        sessionId: session.id,
        sessionStatus: "failed",
      });

      const completedSession = await handle.deps.sessionService.create(
        { project_id: project.id, title: "Completed hook session", agent: "test-agent" },
        { emitStartedHook: false },
      );

      await handle.deps.sessionService.transitionStatus(completedSession.id, "completed", { drainCapacity: false });

      expect(await waitForStoredEvent(enabled.instance.id, project.id, "session.succeeded")).toEqual({
        eventId: "session.succeeded",
        projectId: project.id,
        sessionId: completedSession.id,
        sessionStatus: "completed",
      });
    },
  );
});

testHook(
  "shutdown stops an extension child before draining the session hook that is waiting for it",
  async ({ handle, tempRoot, enableSessionHookExtension }) => {
    const ready = join(tempRoot, "owned-child.pid");
    const release = join(tempRoot, "release-child");
    const drained = join(tempRoot, "hook-drained");
    const script = `
    await Bun.write(${JSON.stringify(ready)}, String(process.pid));
    const timer = setInterval(async () => {
      if (await Bun.file(${JSON.stringify(release)}).exists()) clearInterval(timer);
    }, 20);
  `;
    const project = await handle.deps.projectService.create({ name: "Session hook shutdown" });
    await handle.deps.workspaceService.ensureDefault({
      project_id: project.id,
      root_path: tempRoot,
      name: "Session hook workspace",
    });
    await enableSessionHookExtension(
      project.id,
      `{
    id: "wait-for-child",
    ref: { kind: "hook", id: "wait-for-child" },
    event: { extensionId: "pstdio", kind: "event", id: "session.started" },
    async run(ctx) {
      const child = ctx.process.spawn({
        command: ${JSON.stringify([process.execPath, "-e", script])},
        lifetime: "extension",
      });
      await child.started;
      const exit = await child.exited;
      await remember(ctx,"shutdown-child-exit", exit);
      await Bun.write(${JSON.stringify(drained)}, "done");
    },
  },`,
    );

    let closing: Promise<void> | undefined;
    try {
      await handle.deps.sessionService.create({
        project_id: project.id,
        title: "Session with an owned child",
        agent: "test-agent",
      });
      let pid = 0;
      for (let i = 0; i < 250 && !pid; i++) {
        pid = Number(
          await Bun.file(ready)
            .text()
            .catch(() => ""),
        );
        if (!pid) await Bun.sleep(20);
      }
      expect(pid).toBeGreaterThan(0);
      expect(isProcessAlive(pid)).toBe(true);
      closing = handle.close();
      expect(await exitedWithin(closing, 3_000)).toBe(true);
      expect(isProcessAlive(pid)).toBe(false);
      expect(await Bun.file(drained).text()).toBe("done");
    } finally {
      await Bun.write(release, "");
      await closing;
    }
  },
);

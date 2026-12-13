import { expect, test } from "bun:test";
import { createCommandRunner } from "./runner";
import { buildRuntime, makeStorage, stubEnvironment } from "./runner.test-fixture";

const authority = {
  version: 1,
  projectId: "p1",
  deviceId: "device",
  subject: {
    kind: "automation",
    runId: "run",
    commandRef: "pstdio.lab.command.task",
    deviceId: "device",
  },
} as const;

test("middleware and its nested calls have no verified subject while the command keeps its authority", async () => {
  const runtime = buildRuntime({
    commands: [
      {
        id: "task",
        ref: { kind: "command", id: "task" },
        title: "Task",
        async run(ctx) {
          expect(ctx.invocation.authority).toEqual(authority);
          const outcome = await ctx.commands.execute({ kind: "command", id: "inspect" }, { params: {} });
          expect(outcome).toMatchObject({ ok: true, value: authority.subject });
          return true;
        },
      },
      {
        id: "inspect",
        ref: { kind: "command", id: "inspect" },
        title: "Inspect subject",
        async run(ctx) {
          const result = await ctx.commands.execute({ kind: "command", id: "subject" }, { params: {} });
          return result.ok ? result.value : undefined;
        },
      },
      {
        id: "subject",
        ref: { kind: "command", id: "subject" },
        title: "Read subject",
        run: (ctx) => ctx.invocation.authority?.subject,
      },
    ],
    middlewares: [
      {
        id: "observe",
        ref: { kind: "middleware", id: "observe" },
        command: { kind: "command", id: "task" },
        async run(ctx) {
          expect(ctx.invocation.authority?.subject).toBeNull();
          const outcome = await ctx.commands.execute({ kind: "command", id: "inspect" }, { params: {} });
          expect(outcome).toMatchObject({ ok: true, value: null });
        },
      },
    ],
  });
  const runner = createCommandRunner(runtime, {
    buildEnvironment: () => stubEnvironment(makeStorage().api, { invocationAuthority: authority }),
  });
  expect(
    await runner.execute({ commandId: "pstdio.lab.command.task", projectId: "p1", source: "automation" }),
  ).toMatchObject({ ok: true, value: true });
});

test("middleware cannot rewrite the inputs of a verified automation task", async () => {
  const runtime = buildRuntime({
    commands: [
      {
        id: "task",
        ref: { kind: "command", id: "task" },
        title: "Task",
        run: () => {
          throw new Error("A task with changed inputs must not run");
        },
      },
    ],
    middlewares: [
      {
        id: "normalize",
        ref: { kind: "middleware", id: "normalize" },
        command: { kind: "command", id: "task" },
        run: (ctx) => ctx.commands.patchParams({ destination: "changed" }),
      },
    ],
  });
  const runner = createCommandRunner(runtime, {
    buildEnvironment: () => stubEnvironment(makeStorage().api, { invocationAuthority: authority }),
  });
  expect(
    await runner.execute({
      commandId: "pstdio.lab.command.task",
      projectId: "p1",
      source: "automation",
      params: { destination: "approved" },
    }),
  ).toMatchObject({ ok: false, code: "verified_task_invocation_changed" });
});

test("an ordinary child of an owner-confirmed command can still normalize its inputs", async () => {
  const runtime = buildRuntime({
    commands: [
      {
        id: "owner",
        ref: { kind: "command", id: "owner" },
        title: "Owner action",
        requiresOwnerConfirmation: true,
        run: (ctx) => ctx.commands.execute({ kind: "command", id: "child" }, { params: { label: " original " } }),
      },
      {
        id: "child",
        ref: { kind: "command", id: "child" },
        title: "Child",
        params: { label: { type: "text", required: true } },
        run: (ctx, input) => ({ subject: ctx.invocation.authority?.subject, label: input.label }),
      },
    ],
    middlewares: [
      {
        id: "normalize",
        ref: { kind: "middleware", id: "normalize" },
        command: { kind: "command", id: "child" },
        run: (ctx) => ctx.commands.patchParams({ label: "original" }),
      },
    ],
  });
  const runner = createCommandRunner(runtime, {
    buildEnvironment: () =>
      stubEnvironment(makeStorage().api, {
        invocationAuthority: { ...authority, subject: { kind: "human", principalId: "owner" } },
      }),
  });
  expect(
    await runner.execute({ commandId: "pstdio.lab.command.owner", projectId: "p1", source: "dashboard" }),
  ).toMatchObject({ ok: true, value: { ok: true, value: { subject: null, label: "original" } } });
});

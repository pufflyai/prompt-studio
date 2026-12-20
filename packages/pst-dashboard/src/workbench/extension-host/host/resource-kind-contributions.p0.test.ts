import { expect, test } from "bun:test";
import type { CommandResponse } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { createWorkbench } from "../../model";
import { emptyWorkbenchExtensionMetadata } from "../contributions/extension-contributions";
import { registerWorkbenchExtensionContributions } from "./workbench-extension-host";

const source = { type: "note", id: "one", extensionId: "example.notes", projectId: "project" };
const setup = (value: unknown) => {
  const workbench = createWorkbench();
  const calls: unknown[] = [];
  const registration = registerWorkbenchExtensionContributions({
    workbench,
    projectId: "project",
    executeCommand: (commandId, body, signal) => {
      calls.push({ commandId, body, signal });
      return {
        outcome: { ok: true, status: "success", value, navigationRequests: [{ kind: "href", href: "/ignored" }] },
      } satisfies CommandResponse;
    },
    metadata: {
      ...emptyWorkbenchExtensionMetadata,
      resourceKinds: [
        {
          id: "note",
          localId: "note",
          extensionId: "example.notes",
          relatedOpeningsCommand: "example.notes.command.related",
        },
      ],
    },
  });
  const resolve = (signal = new AbortController().signal) =>
    workbench.resources.getKind("note")!.relatedOpenings!(source, signal);
  return { workbench, registration, calls, resolve };
};
test("resource kind metadata runs its owner command with source context and qualifies returned references", async () => {
  const s = setup([{ resource: { type: "note", id: "two" }, autoOpen: true, region: "side" }]);
  const controller = new AbortController();
  expect(await s.resolve(controller.signal)).toEqual([
    {
      resource: { type: "note", id: "two", extensionId: "example.notes", projectId: "project" },
      autoOpen: true,
      region: "side",
    },
  ]);
  expect(s.calls).toEqual([
    {
      commandId: "example.notes.command.related",
      body: { projectId: "project", resource: source, source: "dashboard" },
      signal: controller.signal,
    },
  ]);
  expect(s.workbench.pages.store.getState().location).toBeUndefined();
  s.registration.dispose();
  expect(s.workbench.resources.getKind("note")).toBeUndefined();
});
test("related opening results reject malformed resources, regions, and opt-in values", async () => {
  for (const value of [
    [{ resource: { id: "two" }, region: "side" }],
    [{ resource: source, region: "overlay" }],
    [{ resource: source, region: "side", autoOpen: "true" }],
  ]) {
    const s = setup(value);
    expect(
      await Promise.resolve(s.resolve()).then(
        () => false,
        () => true,
      ),
    ).toBe(true);
    s.registration.dispose();
  }
});

test("comments-only owners expose handoff controls only when they provide a snapshot", () => {
  for (const activityHandoff of [false, true]) {
    const workbench = createWorkbench();
    const targets = async () => [];
    const registration = registerWorkbenchExtensionContributions({
      workbench,
      projectId: "project",
      executeCommand: () => ({ outcome: { ok: true, status: "success", value: null } }),
      resourceActivity: { api: createMemoryActivity(), watch: async () => {}, targets },
      metadata: {
        ...emptyWorkbenchExtensionMetadata,
        resourceKinds: [
          { id: "note", localId: "note", extensionId: "example.notes", activity: { comments: true }, activityHandoff },
        ],
      },
    });
    expect(Boolean(workbench.resources.getKind("note", "example.notes")!.activity?.targets)).toBe(activityHandoff);
    registration.dispose();
  }
});

test("host composition supplies related openings for an extension-owned kind", async () => {
  const workbench = createWorkbench();
  const calls: unknown[] = [];
  const openings = [{ resource: { ...source, id: "two" }, autoOpen: true, region: "side" as const }];
  const registration = registerWorkbenchExtensionContributions({
    workbench,
    projectId: "project",
    executeCommand() {
      throw new Error("The data owner does not choose the project's related opener");
    },
    resolveRelatedResourceOpenings: async (resource, signal) => {
      calls.push({ resource, signal });
      return openings;
    },
    metadata: {
      ...emptyWorkbenchExtensionMetadata,
      resourceKinds: [{ id: "note", localId: "note", extensionId: "example.notes" }],
    },
  });
  try {
    const signal = new AbortController().signal;
    expect(await workbench.resources.getKind("note")!.relatedOpenings!(source, signal)).toEqual(openings);
    expect(calls).toEqual([{ resource: source, signal }]);
  } finally {
    registration.dispose();
    await workbench.dispose();
  }
});

test("a resource kind with a resolve command reports a missing resource as null", async () => {
  for (const [value, expected] of [
    [
      { ...source, label: "Current note" },
      { ...source, label: "Current note" },
    ],
    [null, null],
  ] as const) {
    const workbench = createWorkbench();
    const calls: unknown[] = [];
    registerWorkbenchExtensionContributions({
      workbench,
      projectId: "project",
      executeCommand: (commandId, body) => {
        calls.push({ commandId, body });
        return { outcome: { ok: true, status: "success", value, navigationRequests: [] } } satisfies CommandResponse;
      },
      metadata: {
        ...emptyWorkbenchExtensionMetadata,
        resourceKinds: [
          {
            id: "note",
            localId: "note",
            extensionId: "example.notes",
            resolveCommand: "example.notes.command.resolve",
          },
        ],
      },
    });
    expect(await workbench.resources.getKind("note")!.lookup!(source, new AbortController().signal)).toEqual(expected);
    expect(calls).toEqual([
      {
        commandId: "example.notes.command.resolve",
        body: { projectId: "project", resource: source, source: "dashboard" },
      },
    ]);
  }
});

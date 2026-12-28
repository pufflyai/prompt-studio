import { describe, expect, test } from "bun:test";
import type { WorkbenchExtensionCommandPaletteResourceRecord } from "@pstdio/sdk/api";
import { createWorkbench } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { executeWorkbenchExtensionCommand } from "../host/workbench-extension-command";
import { registerWorkbenchExtensionCommandPaletteResources } from "./command-palette-resource-contributions";

const record: WorkbenchExtensionCommandPaletteResourceRecord = {
  id: "lab.slides",
  extensionId: "pstdio.lab",
  title: "Slides",
  resourceKind: "slide",
  queryHandlerId: "lab.querySlides",
};

describe("registerWorkbenchExtensionCommandPaletteResources", () => {
  test("queries the provider command and maps items, executing the command target on activate", async () => {
    const workbench = createWorkbench();
    const calls: Array<{ commandId: string; body: Record<string, unknown> }> = [];
    const executeCommand = (commandId: string, body: Record<string, unknown>) => {
      calls.push({ commandId, body });
      if (commandId === "lab.querySlides") {
        return {
          items: [
            {
              id: "intro",
              label: "Intro",
              description: "First slide",
              icon: "Presentation",
              target: {
                kind: "command",
                target: {
                  command: { kind: "command", id: "openSlide" },
                  params: { slideId: "intro" },
                },
              },
            },
          ],
        };
      }
      return undefined;
    };

    registerWorkbenchExtensionCommandPaletteResources({ executeCommand, projectId: "p1", workbench }, [record]);

    expect(workbench.commandPaletteResources.listProviders().map((provider) => provider.title)).toEqual(["Slides"]);

    const results = await workbench.commandPaletteResources.queryProviders({ query: "in", limit: 10 });
    expect(results).toEqual([
      {
        providerId: "lab.slides",
        title: "Slides",
        results: [
          expect.objectContaining({
            id: "lab.slides:intro",
            label: "Intro",
            description: "First slide",
            icon: "Presentation",
            group: "Slides",
          }),
        ],
      },
    ]);

    const queryCall = calls.find((call) => call.commandId === "lab.querySlides");
    expect(queryCall?.body).toMatchObject({
      projectId: "p1",
      params: { providerId: "lab.slides", query: "in", limit: 10 },
    });

    await results[0]?.results[0]?.activate();
    const activateCall = calls.find((call) => call.commandId === "pstdio.lab.command.openSlide");
    expect(activateCall?.body).toMatchObject({ params: { slideId: "intro" } });
  });
});

test("keeps canonical resource identity from owner navigation results", async () => {
  const workbench = createWorkbench();
  registerWorkbenchExtensionCommandPaletteResources(
    {
      projectId: "p1",
      workbench,
      executeCommand: () => ({
        items: [
          {
            id: "intro",
            label: "Intro",
            target: {
              kind: "page",
              page: { kind: "page", id: "slides" },
              resource: { type: "slide", id: "intro" },
            },
          },
        ],
      }),
    },
    [record],
  );
  const groups = await workbench.commandPaletteResources.queryProviders({ query: "", limit: 10 });
  expect(groups[0]?.results[0]?.resource).toEqual({
    type: "slide",
    id: "intro",
    projectId: "p1",
    extensionId: "pstdio.lab",
  });
});

test("passes search cancellation to the owner command", async () => {
  const workbench = createWorkbench();
  const signal = new AbortController().signal;
  let received: AbortSignal | undefined;
  registerWorkbenchExtensionCommandPaletteResources(
    {
      projectId: "p1",
      workbench,
      executeCommand: (_id, _body, requestSignal) => {
        received = requestSignal;
        return { items: [] };
      },
    },
    [record],
  );
  await workbench.commandPaletteResources.queryProviders({ query: "", limit: 25, signal });
  expect(received).toBe(signal);
});

test("resource queries retain the declared kind and live accessible indicator", async () => {
  const workbench = createWorkbench();
  registerWorkbenchExtensionCommandPaletteResources(
    {
      projectId: "p1",
      workbench,
      executeCommand: () => ({
        items: [
          {
            id: "saved",
            label: "Saved",
            indicator: { icon: "circle-check", color: "fg.success", label: "Completed" },
            target: {
              kind: "page",
              page: { kind: "page", id: "slides" },
              resource: { type: "slide", extensionId: "owner", projectId: "p1", id: "saved" },
            },
          },
        ],
      }),
    },
    [record],
  );
  expect(workbench.commandPaletteResources.listProviders()[0]).toMatchObject({ resourceKind: "slide" });
  const groups = await workbench.commandPaletteResources.queryProviders({ query: "", limit: 100 });
  expect(groups[0]?.results[0]).toMatchObject({
    indicator: { icon: "circle-check", color: "fg.success", label: "Completed" },
    resource: { extensionId: "owner", projectId: "p1", id: "saved" },
  });
  await workbench.dispose();
});

test("a selected provider result shares admission with the registered action", async () => {
  const commandId = "pstdio.lab.command.publish";
  const workbench = createWorkbench();
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const release = Promise.withResolvers<string>();
  let writes = 0;
  const context = {
    projectId: "p1",
    workbench,
    operations,
    metadata: { commands: [{ id: commandId, extensionId: record.extensionId, title: "Publish", mutating: true }] },
    executeCommand: (id: string) => {
      if (id === commandId) {
        writes++;
        return release.promise;
      }
      return {
        items: [
          {
            id: "intro",
            label: "Intro",
            target: { kind: "command", target: { command: { kind: "command", id: "publish" } } },
          },
        ],
      };
    },
  };
  try {
    registerWorkbenchExtensionCommandPaletteResources(context, [record]);
    const groups = await workbench.commandPaletteResources.queryProviders({ query: "", limit: 10 });
    const first = executeWorkbenchExtensionCommand(context, commandId, { foreground: true });
    const activation = groups[0]!.results[0]!.activate();
    release.resolve("Published");
    await expect(activation).rejects.toThrow("still pending");
    expect(await first).toBe("Published");
    expect(writes).toBe(1);
  } finally {
    release.resolve("Published");
    await workbench.dispose();
  }
});

test("resource searches continue only the provider with a next page", async () => {
  const workbench = createWorkbench();
  const requests: unknown[] = [];
  registerWorkbenchExtensionCommandPaletteResources(
    {
      projectId: "p1",
      workbench,
      executeCommand: (_id, body) => {
        requests.push(body.params);
        return requests.length === 1 ? { items: [], nextCursor: "second" } : { items: [] };
      },
    },
    [record],
  );
  const next = new Map<string, string>();
  await workbench.commandPaletteResources.queryProviders({ query: "chapter", limit: 25, page: { next } });
  expect(next.get(record.id)).toBe("second");
  const last = new Map<string, string>();
  await workbench.commandPaletteResources.queryProviders({
    query: "chapter",
    limit: 25,
    page: { cursors: next, next: last },
  });
  expect(requests[1]).toMatchObject({ query: "chapter", cursor: "second", limit: 25 });
  expect(last.size).toBe(0);
});

test("website results with a declared resource kind keep their identity for the link picker", async () => {
  const workbench = createWorkbench();
  const href = "https://example.org/items/42";
  try {
    registerWorkbenchExtensionCommandPaletteResources(
      {
        projectId: "p1",
        workbench,
        executeCommand: () => ({
          items: [
            { id: href, label: "Item 42", target: { kind: "href", href } },
            { id: "docs", label: "Help", target: { kind: "href", href: "https://example.org/docs" } },
          ],
        }),
      },
      [{ ...record, resourceKindExtensionId: "example.owner" }],
    );
    const [group] = await workbench.commandPaletteResources.queryProviders({ query: "", limit: 10 });
    expect(group?.results[0]?.resource).toMatchObject({
      type: record.resourceKind,
      id: href,
      extensionId: "example.owner",
      projectId: "p1",
    });
    expect(group?.results[0]?.target).toEqual({ kind: "href", href });
    expect(group?.results[1]?.resource).toBeUndefined();
  } finally {
    await workbench.dispose();
  }
});

test("an item that opens a page about another kind keeps its declared identity", async () => {
  const workbench = createWorkbench();
  registerWorkbenchExtensionCommandPaletteResources(
    {
      projectId: "p1",
      workbench,
      executeCommand: () => ({
        items: [
          {
            id: "run",
            label: "Demo",
            icon: "monitor",
            target: {
              kind: "page",
              page: { kind: "page", id: "machine" },
              resource: { type: "machine", id: "cloud.machine", label: "Machine" },
            },
          },
        ],
      }),
    },
    [record],
  );
  const groups = await workbench.commandPaletteResources.queryProviders({ query: "", limit: 10 });
  expect(groups[0]?.results[0]?.resource).toEqual({
    type: "slide",
    id: "run",
    extensionId: "pstdio.lab",
    projectId: "p1",
    label: "Demo",
    icon: "monitor",
  });
  await workbench.dispose();
});

import { describe, expect, test } from "bun:test";
import { createNavigationTreeRegistry } from "./navigation-tree-registry";

const project = { kind: "mode" as const, id: "project", extensionId: "pstdio" };

test("does not delegate resource moves from another workbench registry", async () => {
  let moves = 0;
  const contribution = {
    id: "notes",
    owner: project,
    sourceExtensionId: "notes",
    declarationIndex: 0,
    viewId: "notes-view",
  };
  const create = () =>
    createNavigationTreeRegistry({
      getViewSections: () => [{ id: "notes", nodes: [{ id: "note", label: "Note", canDrag: true }] }],
      moveViewNode: () => {
        moves++;
      },
    });
  const first = create(),
    second = create();
  first.registerContribution(contribution);
  second.registerContribution(contribution);
  const [section] = await first.getSections(project);
  await second.moveNode({ ...section.nodes[0] }, undefined);
  expect(moves).toBe(0);
  await first.moveNode({ ...section.nodes[0] }, undefined);
  expect(moves).toBe(1);
});

describe("navigation tree registry", () => {
  test("cancelling composed navigation stops publishing pending contributions", async () => {
    const controller = new AbortController();
    const entered = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const registry = createNavigationTreeRegistry();
    const published: unknown[] = [];
    registry.registerContribution({
      id: "first",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: async () => {
        entered.resolve();
        await released.promise;
        return [];
      },
    });
    registry.registerContribution({
      id: "later",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 1,
      getSections: () => [{ id: "ready", nodes: [] }],
    });
    const result = registry.getSections(project, "content", {
      signal: controller.signal,
      onProgress: (sections) => published.push(sections),
    });
    await entered.promise;
    await Bun.sleep(0);
    controller.abort();
    const beforeAbort = published.length;
    released.resolve();
    await expect(result).rejects.toThrow();
    expect(published.length).toBe(beforeAbort);
  });
  test("keeps owner declarations first and sorts foreign extensions by fully qualified id", async () => {
    const registry = createNavigationTreeRegistry();
    registry.registerContribution({
      id: "zeta.items",
      owner: project,
      sourceExtensionId: "zeta.extension",
      declarationIndex: 0,
      getSections: () => [{ id: "zeta", label: "Zeta", nodes: [] }],
    });
    registry.registerContribution({
      id: "project.second",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 1,
      getSections: () => [{ id: "project", nodes: [{ id: "notifications", label: "Notifications" }] }],
    });
    registry.registerContribution({
      id: "alpha.items",
      owner: project,
      sourceExtensionId: "alpha.extension",
      declarationIndex: 0,
      getSections: () => [{ id: "alpha", label: "Alpha", nodes: [] }],
    });
    registry.registerContribution({
      id: "project.first",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: () => [{ id: "project", nodes: [{ id: "search", label: "Search" }] }],
    });

    expect((await registry.getSections(project, "content")).map((section) => section.id)).toEqual([
      "project",
      "alpha",
      "zeta",
    ]);
    expect((await registry.getSections(project, "content"))[0]?.nodes.map((node) => node.id)).toEqual([
      "search",
      "notifications",
    ]);
  });

  test("places extension sections without a label in the root section", async () => {
    const registry = createNavigationTreeRegistry();
    registry.registerContribution({
      id: "project.nav",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: () => [{ id: "navigation.root", nodes: [{ id: "search", label: "Search" }] }],
    });
    registry.registerContribution({
      id: "lab.examples",
      idScope: "lab.examples",
      owner: project,
      sourceExtensionId: "pstdio.extension-lab",
      declarationIndex: 0,
      getSections: () => [{ id: "examples", label: "Examples", nodes: [{ id: "scribble", label: "Scribble" }] }],
    });
    registry.registerContribution({
      id: "note-list",
      idScope: "note-list",
      owner: project,
      sourceExtensionId: "pstdio.notes",
      declarationIndex: 0,
      getSections: () => [
        { id: "notes", nodes: [{ id: "notes", label: "Notes", children: [{ id: "n1", label: "N1" }] }] },
      ],
    });

    const sections = await registry.getSections(project, "content");
    expect(sections.map((section) => section.id)).toEqual(["navigation.root", "lab.examples:examples"]);
    expect(sections[0]?.nodes.map((node) => node.id)).toEqual(["search", "note-list:notes"]);
    expect(sections[0]?.nodes[1]?.children?.map((node) => node.id)).toEqual(["note-list:n1"]);
  });
  test("keeps each slot's root section separate so pinned rows never merge into the body", async () => {
    const registry = createNavigationTreeRegistry();
    for (const slot of ["header", "content", "footer"] as const)
      registry.registerContribution({
        id: `lab.${slot}`,
        owner: project,
        sourceExtensionId: "pstdio.extension-lab",
        declarationIndex: 0,
        slot,
        getSections: () => [{ id: "items", nodes: [{ id: slot, label: slot }] }],
      });

    const ids = await Promise.all(
      (["header", "content", "footer"] as const).map(async (slot) =>
        (await registry.getSections(project, slot)).map((section) => section.id),
      ),
    );
    expect(ids).toEqual([["navigation.header"], ["navigation.root"], ["navigation.footer"]]);
  });
  test("attaches one opaque owner key to every section and row", async () => {
    const registry = createNavigationTreeRegistry();
    registry.registerContribution({
      id: "project.items",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: () => [
        {
          id: "project",
          nodes: [{ id: "sessions", label: "Sessions", children: [{ id: "one", label: "One" }] }],
        },
      ],
    });

    const section = (await registry.getSections(project, "content"))[0];
    expect(section?.moveScope).toBe("mode:pstdio:project");
    expect(section?.canHide).toBe(true);
    expect(section?.canReorder).toBe(true);
    expect(section?.nodes[0]?.moveScope).toBe("mode:pstdio:project");
    expect(section?.nodes[0]?.canHide).toBe(true);
    expect(section?.nodes[0]?.canReorder).toBe(true);
    expect(section?.nodes[0]?.children?.[0]?.moveScope).toBe("mode:pstdio:project");
  });

  test("keeps page-owned level rows fixed unless they opt in, while their sections stay customizable", async () => {
    const registry = createNavigationTreeRegistry();
    const notesPage = { kind: "page" as const, id: "notes", extensionId: "notes" };
    registry.registerContribution({
      id: "notes.list",
      owner: notesPage,
      sourceExtensionId: "notes",
      declarationIndex: 0,
      getSections: () => [
        {
          id: "notes",
          label: "Notes",
          nodes: [
            { id: "note", label: "Note" },
            { id: "pinned", label: "Pinned", canHide: true, canReorder: true },
          ],
        },
      ],
    });

    const section = (await registry.getSections(notesPage, "content"))[0];
    expect(section?.canHide).toBe(true);
    expect(section?.canReorder).toBe(true);
    expect(section?.nodes.map((node) => node.canHide)).toEqual([false, true]);
    expect(section?.nodes.map((node) => node.canReorder)).toEqual([false, true]);
  });

  test("keeps projected tree ids separate and delegates lazy children to their source", async () => {
    const registry = createNavigationTreeRegistry();
    const sourceNode = { id: "folder", label: "Folder", collapsible: true };
    registry.registerContribution({
      id: "alpha.tree",
      idScope: "alpha.tree",
      owner: project,
      sourceExtensionId: "alpha.extension",
      declarationIndex: 0,
      defaultExpandedSectionIds: ["files"],
      getSections: () => [{ id: "files", label: "Files", nodes: [sourceNode] }],
      getChildren: (node) => [{ id: `${node.id}-child`, label: "Child" }],
    });
    registry.registerContribution({
      id: "beta.tree",
      idScope: "beta.tree",
      owner: project,
      sourceExtensionId: "beta.extension",
      declarationIndex: 0,
      getSections: () => [{ id: "files", label: "Files", nodes: [{ id: "folder", label: "Folder" }] }],
    });

    const sections = await registry.getSections(project);
    expect(sections.map((section) => section.id)).toEqual(["alpha.tree:files", "beta.tree:files"]);
    expect(sections.map((section) => section.nodes[0]?.id)).toEqual(["alpha.tree:folder", "beta.tree:folder"]);
    expect(registry.getDefaultExpandedSectionIds(project)).toEqual(["alpha.tree:files"]);
    expect(await registry.getChildren(sections[0]!.nodes[0]!)).toEqual([
      expect.objectContaining({ id: "alpha.tree:folder-child", moveScope: "mode:pstdio:project" }),
    ]);
  });
});

test("lazy children retain their owner resource and use the current cancellation signal", async () => {
  const registry = createNavigationTreeRegistry();
  const ticket = { type: "ticket", id: "parent-ticket" };
  const seen: unknown[] = [];
  registry.registerContribution({
    id: "files",
    owner: { kind: "page", id: "ticket", extensionId: "planner" },
    sourceExtensionId: "planner",
    declarationIndex: 0,
    getSections: () => [
      { id: "files", nodes: [{ id: "folder", label: "Folder", children: [{ id: "nested", label: "Nested" }] }] },
    ],
    getChildren: (_node, context) => {
      seen.push(context);
      return [{ id: "deeper", label: "Deeper" }];
    },
  });
  const [section] = await registry.getSections({ kind: "page", id: "ticket", extensionId: "planner" }, "content", {
    resource: ticket,
  });
  const signal = new AbortController().signal;
  const context = { resource: { type: "file", id: "active-child" }, signal };
  const children = await registry.getChildren(section!.nodes[0]!, context);
  await registry.getChildren(children[0]!, context);
  await registry.getChildren(section!.nodes[0]!.children![0]!, context);
  expect(seen).toEqual(Array.from({ length: 3 }, () => ({ resource: ticket, signal })));
});

test("declared navigation actions follow contribution lifetime without reading dynamic trees", () => {
  const registry = createNavigationTreeRegistry();
  const action = { kind: "href" as const, href: "https://example.com" };
  const registration = registry.registerContribution({
    id: "links",
    owner: project,
    sourceExtensionId: "tools.links",
    declarationIndex: 0,
    getSections: () => {
      throw new Error("Must not fetch tree data for shortcut discovery");
    },
    listActions: () => [{ label: "Visit site", action }],
  });
  expect(registry.listActions()).toEqual([{ label: "Visit site", action, ownerId: "tools.links" }]);
  registration.dispose();
  expect(registry.listActions()).toEqual([]);
});

test("places trailing utility contributions after extension tools", async () => {
  const registry = createNavigationTreeRegistry();
  for (const [id, sourceExtensionId, order] of [
    ["settings", "pstdio", 1],
    ["skills", "pstdio.skill-browser", 0],
    ["help", "pstdio", 0],
  ] as const)
    registry.registerContribution({
      id,
      owner: project,
      sourceExtensionId,
      declarationIndex: 0,
      order,
      slot: "footer",
      getSections: () => [{ id: "navigation.footer", nodes: [{ id, label: id }] }],
    });
  const sections = await registry.getSections(project, "footer");
  expect(sections.flatMap((section) => section.nodes.map((node) => node.id))).toEqual(["help", "skills", "settings"]);
});

test("projects inline editors to their visible rows while preserving command arguments", async () => {
  const registry = createNavigationTreeRegistry();
  registry.registerContribution({
    id: "note-list",
    idScope: "note-list",
    owner: project,
    sourceExtensionId: "pstdio.notes",
    declarationIndex: 0,
    getSections: () => [
      {
        id: "notes",
        nodes: [
          {
            id: "notes",
            label: "Notes",
            actions: [{ id: "add", inlineInput: { field: "title", placement: "child", nodeId: "notes" } }],
            children: [
              {
                id: "n1",
                label: "N1",
                contextMenuActions: [
                  {
                    id: "rename",
                    args: { noteId: "n1" },
                    inlineInput: { field: "title", placement: "replace", nodeId: "n1" },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  const [section] = await registry.getSections(project, "content");
  const [notes] = section.nodes;
  expect(notes.actions?.[0]?.inlineInput?.nodeId).toBe("note-list:notes");
  expect(notes.children?.[0]?.contextMenuActions?.[0]).toMatchObject({
    args: { noteId: "n1" },
    inlineInput: { nodeId: "note-list:n1" },
  });
});

// Critical: the session list reads again whenever any session changes, so unchanged rows must keep their projection.
test("a row its renderer kept keeps its projection when the tree reads again", async () => {
  const kept = { id: "kept", label: "Kept" };
  let nodes = [kept, { id: "changed", label: "Before" }];
  const registry = createNavigationTreeRegistry({ getViewSections: () => [{ id: "sessions", nodes }] });
  registry.registerContribution({
    id: "sessions",
    owner: project,
    sourceExtensionId: "sessions",
    declarationIndex: 0,
    viewId: "sessions-view",
  });
  const [first] = await registry.getSections(project);
  nodes = [kept, { id: "changed", label: "After" }];
  const [second] = await registry.getSections(project);
  expect(second?.nodes[0]).toBe(first?.nodes[0]);
  expect(second?.nodes[1]).not.toBe(first?.nodes[1]);
  expect(second?.nodes[1]?.label).toBe("After");
});

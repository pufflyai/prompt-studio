import { expect, test } from "bun:test";
import { Activity } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type TreeViewSection } from "../../model";
import { createLevelNavigation } from "../../model/controllers/page-location/navigation-level-composition";
import { useTreeData } from "./use-tree-data";

test("visible fixed groups revalidate their retained child pages after refresh", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let revision = 0;
  let continuations = 0;
  workbench.views.registerView({
    id: "fixed-groups",
    title: "Groups",
    body: {
      kind: "tree",
      getChildren: () => [],
      getBody: () => [
        {
          id: "resources",
          nodes: [
            {
              id: "custom",
              label: "Custom resources",
              collapsible: false,
              children: [{ id: "first", label: `First ${revision}` }],
              nextPage: async () => {
                continuations++;
                return { nodes: [{ id: "second", label: `Second ${revision}` }] };
              },
            },
          ],
        },
      ],
    },
  });
  let value!: ReturnType<typeof useTreeData>;
  const Capture = () => {
    value = useTreeData(workbench, "fixed-groups");
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    await act(async () => {
      await value.body[0]!.nodes[0]!.pagination!.loadMore();
    });
    expect(continuations).toBe(1);
    revision++;
    await act(async () => workbench.views.reads.invalidate("fixed-groups"));
    expect(continuations).toBe(2);
    expect(value.body[0]!.nodes[0]!.children?.map((node) => node.label)).toEqual(["First 1", "Second 1"]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("an equal-data automatic root refresh keeps rendered paging usable and clean Activity returns reuse pages", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let roots = 0;
  let continuations = 0;
  const sections: TreeViewSection[] = [
    {
      id: "history",
      nodes: [{ id: "one", label: "One" }],
      nextPage: async () => {
        continuations++;
        return { nodes: [{ id: "two", label: "Two" }] };
      },
    },
  ];
  workbench.views.registerView({
    id: "history",
    title: "History",
    body: {
      kind: "tree",
      getBody: () => {
        roots++;
        return sections;
      },
      getChildren: () => [],
    },
  });
  const values: Record<string, ReturnType<typeof useTreeData>> = {};
  const Capture = ({ name }: { name: string }) => {
    values[name] = useTreeData(workbench, "history", undefined, undefined, undefined, name);
    return null;
  };
  const content = (visible: boolean) => (
    <Activity mode={visible ? "visible" : "hidden"}>
      <Capture name="one" />
      <Capture name="two" />
    </Activity>
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(content(true));
    });
    expect(roots).toBe(1);
    await act(async () => workbench.views.reads.invalidate("history"));
    expect(roots).toBe(2);
    await act(async () => {
      await values.one.body[0]!.pagination!.loadMore();
    });
    expect(continuations).toBe(1);
    expect(values.two.body[0]!.nodes.map((node) => node.id)).toEqual(["one", "two"]);
    await act(async () => renderer!.update(content(false)));
    await act(async () => renderer!.update(content(true)));
    expect(roots).toBe(2);
    expect(continuations).toBe(1);
    expect(values.one.body[0]!.nodes.map((node) => node.id)).toEqual(["one", "two"]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("expanded lazy folders introduced by later pages share child reads and refresh without toggling expansion", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let children = [{ id: "old", label: "Old" }];
  let childReads = 0;
  let pageReads = 0;
  const sections: TreeViewSection[] = [
    {
      id: "history",
      nodes: [{ id: "first", label: "First" }],
      nextPage: async () => {
        pageReads++;
        return { nodes: [{ id: "folder", label: "Folder", collapsible: true }] };
      },
    },
  ];
  workbench.views.registerView({
    id: "history",
    title: "History",
    body: {
      kind: "tree",
      getBody: () => sections,
      getChildren: () => {
        childReads++;
        return children;
      },
    },
  });
  const values: Record<string, ReturnType<typeof useTreeData>> = {};
  const Capture = ({ name }: { name: string }) => {
    values[name] = useTreeData(workbench, "history", undefined, undefined, undefined, name);
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <>
          <Capture name="one" />
          <Capture name="two" />
        </>,
      );
    });
    await act(async () => {
      await values.one.body[0]!.pagination!.loadMore();
    });
    await act(async () => {
      getWorkbenchRenderers(workbench).setNodeExpanded("history", "folder", true);
    });
    expect(childReads).toBe(1);
    expect(values.two.body[0]!.nodes[1]!.children?.map((node) => node.id)).toEqual(["old"]);
    children = [{ id: "new", label: "New" }];
    await act(async () => workbench.views.reads.invalidate("history"));
    expect(pageReads).toBe(2);
    expect(childReads).toBe(2);
    expect(values.one.body[0]!.nodes[1]!.children?.map((node) => node.id)).toEqual(["new"]);
    expect(values.two.body[0]!.nodes[1]!.children?.map((node) => node.id)).toEqual(["new"]);
    children = [];
    await act(async () => workbench.views.reads.invalidate("history"));
    expect(childReads).toBe(3);
    expect(values.one.body[0]!.nodes[1]!.children).toEqual([]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("returning while a cancelled later-page child drains resumes its shared read without a folder error", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const held = Promise.withResolvers<import("../../model").TreeNode[]>();
  let childReads = 0;
  let signal!: AbortSignal;
  workbench.views.registerView({
    id: "history",
    title: "History",
    body: {
      kind: "tree",
      getBody: () => [
        {
          id: "history",
          nodes: [],
          nextPage: async () => ({ nodes: [{ id: "folder", label: "Folder", collapsible: true }] }),
        },
      ],
      getChildren: async (node, ctx) => {
        expect(node.children).toBeUndefined();
        signal = ctx.signal!;
        return ++childReads === 1 ? held.promise : [{ id: "fresh", label: "Fresh" }];
      },
    },
  });
  const values: Record<string, ReturnType<typeof useTreeData>> = {};
  const Capture = ({ name }: { name: string }) => {
    values[name] = useTreeData(workbench, "history", undefined, undefined, undefined, name);
    return null;
  };
  const content = (visible: boolean) => (
    <Activity mode={visible ? "visible" : "hidden"}>
      <Capture name="one" />
      <Capture name="two" />
    </Activity>
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(content(true));
    });
    await act(async () => {
      await values.one.body[0]!.pagination!.loadMore();
    });
    await act(async () => {
      getWorkbenchRenderers(workbench).setNodeExpanded("history", "folder", true);
    });
    // An optimistic move's partial child projection cannot masquerade as authoritative folder contents.
    await act(async () =>
      values.one.loadChildren({ id: "folder", label: "Folder", children: [{ id: "partial", label: "Partial" }] }),
    );
    expect(childReads).toBe(1);
    await act(async () => renderer!.update(content(false)));
    expect(signal.aborted).toBe(true);
    await act(async () => renderer!.update(content(true)));
    expect(childReads).toBe(1);
    await act(async () => {
      held.resolve([{ id: "stale", label: "Stale" }]);
    });
    expect(childReads).toBe(2);
    expect(values.two.body[0]!.nodes[0]!.children?.map((node) => node.id)).toEqual(["fresh"]);
    expect(workbench.notifications.listNotifications()).toEqual([]);
  } finally {
    held.resolve([]);
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test.each([
  "accepted",
  "failed",
] as const)("fresh opaque structure nodes remain renderable through a %s native root read", async (outcome) => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const held = Promise.withResolvers<TreeViewSection[]>();
  const provenance = Symbol("provider");
  const provider = {};
  workbench.views.registerView({
    id: "navigation",
    title: "Navigation",
    body: {
      kind: "tree",
      getHeaderStructure: () => [
        {
          id: "header",
          nodes: [Object.defineProperty({ id: "project", label: "Project" }, provenance, { value: provider })],
        },
      ],
      getHeader: () => held.promise,
      getBody: () => held.promise,
      getFooter: () => held.promise,
      getChildren: () => [],
    },
  });
  let value: ReturnType<typeof useTreeData> | undefined;
  let renders = 0;
  const Capture = () => {
    if (++renders > 100) throw new Error("A native placeholder rendered repeatedly without an input change");
    value = useTreeData(workbench, "navigation");
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    expect(value?.header[0]?.nodes[0]?.label).toBe("Project");
    expect(Object.getOwnPropertyDescriptor(value?.header[0]?.nodes[0], provenance)?.value).toBe(provider);
    await act(async () => {
      if (outcome === "accepted") held.resolve([{ id: "header", nodes: [{ id: "accepted", label: "Accepted" }] }]);
      else held.reject(new Error("Read interrupted"));
    });
    if (outcome === "accepted") expect(value?.header[0]?.nodes[0]?.label).toBe("Accepted");
    else {
      expect(value?.error).toBe("Read interrupted");
      expect(value?.header[0]?.nodes[0]?.label).toBe("Project");
    }
  } finally {
    held.resolve([]);
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("tree change hints refresh the mounted tree and detach when its presentation hides", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let nodes = [{ id: "old", label: "Old" }];
  let invalidate: (() => void) | undefined;
  let subscriptions = 0;
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: {
      kind: "tree",
      getBody: () => [{ id: "files", nodes }],
      getChildren: () => [],
      subscribe: (_ctx, listener) => {
        subscriptions++;
        invalidate = listener;
        return () => {
          subscriptions--;
          invalidate = undefined;
        };
      },
    },
  });
  let value: ReturnType<typeof useTreeData> | undefined;
  const Capture = () => {
    value = useTreeData(workbench, "files");
    return null;
  };
  const content = (visible: boolean) => (
    <Activity mode={visible ? "visible" : "hidden"}>
      <Capture />
    </Activity>
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(content(true));
    });
    expect(subscriptions).toBe(1);
    expect(value?.body[0]?.nodes[0]?.id).toBe("old");
    nodes = [{ id: "external", label: "External" }];
    await act(async () => invalidate?.());
    expect(value?.body[0]?.nodes[0]?.id).toBe("external");
    await act(async () => renderer!.update(content(false)));
    expect(subscriptions).toBe(0);
    await act(async () => renderer!.update(content(true)));
    expect(subscriptions).toBe(1);
  } finally {
    await act(async () => renderer?.unmount());
    expect(subscriptions).toBe(0);
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("opening a session from a later Sidenav page keeps all loaded rows visible", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const page = (id: string) => ({ kind: "page" as const, extensionId: "test", id });
  workbench.modes.registerMode({ id: "project", activate() {} });
  for (const id of ["home", "sessions", "conversation"]) {
    workbench.pages.registerPage({
      id,
      ref: page(id),
      path: id,
      modeId: "project",
      parentId: id === "conversation" ? "sessions" : undefined,
      resource: id === "conversation" ? { kinds: [{ kind: "resource-kind", id: "session" }] } : undefined,
      main: { kind: "panels" },
      slots: [],
    });
  }
  workbench.navigationTrees.registerContribution({
    id: "sessions",
    owner: page("sessions"),
    sourceExtensionId: "test",
    declarationIndex: 0,
    getSections: () => [
      {
        id: "history",
        nodes: [{ id: "recent", label: "Recent" }],
        nextPage: async () => ({ nodes: [{ id: "older", label: "Older" }] }),
      },
    ],
  });
  const navigation = createLevelNavigation(workbench);
  workbench.views.registerView({
    id: "navigation",
    title: "Navigation",
    body: {
      kind: "tree",
      getReadKey: navigation.getReadKey,
      getGroupScope: navigation.getGroupScope,
      getBody: () => navigation.getSections("content"),
      getChildren: () => [],
    },
  });
  workbench.pageLocations.setProject("project");
  workbench.pageLocations.navigate({ kind: "page", page: page("home") });
  workbench.pages.setNavigationLocation({ page: page("sessions") });
  const renders: string[][] = [];
  let value!: ReturnType<typeof useTreeData>;
  const Capture = () => {
    value = useTreeData(
      workbench,
      "navigation",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      navigation.getStateScope(),
    );
    renders.push(value.body.flatMap((section) => section.nodes.map((node) => node.id)));
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    await act(async () => {
      await value.body[0]!.pagination!.loadMore();
    });
    expect(renders.at(-1)).toEqual(["recent", "older"]);
    renders.length = 0;
    await act(async () => {
      workbench.pageLocations.navigate({
        kind: "page",
        page: page("conversation"),
        resource: { type: "session", id: "older" },
      });
    });
    expect(workbench.pages.store.getState().location?.page).toEqual(page("conversation"));
    expect(renders.length).toBeGreaterThan(0);
    for (const rows of renders) expect(rows).toEqual(["recent", "older"]);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

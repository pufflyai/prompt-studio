import { expect, jest, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { useTreeController } from "./use-tree-controller";
import { useTreeData } from "./use-tree-data";

test("a live sidebar refreshes its contributing view when the remote changes", async () => {
  const workbench = createWorkbench();
  const owner = { kind: "page", id: "ticket", extensionId: "planner" } as const;
  const resource = { type: "run", id: "one", metadata: { liveStatus: true } };
  let status = "Running";
  let calls = 0;
  const slow = Promise.withResolvers<void>();
  workbench.views.registerView({
    id: "links",
    title: "Links",
    body: {
      kind: "tree",
      getBody: async () => {
        if (++calls > 1) await slow.promise;
        return [{ id: "runs", nodes: [{ id: "run", label: status, resource }] }];
      },
      getChildren: () => [],
    },
  });
  workbench.navigationTrees.registerContribution({
    id: "related",
    owner,
    sourceExtensionId: "planner",
    declarationIndex: 0,
    viewId: "links",
  });
  workbench.views.registerView({
    id: "sidebar",
    title: "Sidebar",
    body: {
      kind: "tree",
      getBody: () => workbench.navigationTrees.getSections(owner),
      getChildren: () => [],
    },
  });
  workbench.navigationTrees.onDidChange(() => workbench.views.refreshView("sidebar"));
  let label: string | undefined;
  const Probe = () => {
    label = useTreeData(workbench, "sidebar").body[0]?.nodes[0]?.label;
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  jest.useFakeTimers();
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    expect(label).toBe("Running");
    status = "Completed";
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(calls).toBe(2);
    await act(async () => slow.resolve());
    expect(label).toBe("Completed");
  } finally {
    slow.resolve();
    await act(async () => tree?.unmount());
    jest.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});

test("a deferred navigation tree starts one read when the restored editor releases it", async () => {
  const workbench = createWorkbench();
  let reads = 0;
  workbench.views.registerView({
    id: "navigation",
    title: "Navigation",
    body: {
      kind: "tree",
      getBody: () => {
        reads++;
        return [{ id: "files", nodes: [{ id: "notes", label: "Notes" }] }];
      },
      getChildren: () => [],
    },
  });
  let label: string | undefined;
  const Probe = ({ enabled }: { enabled: boolean }) => {
    const data = useTreeData(workbench, "navigation", { enabled });
    label = data.body[0]?.nodes[0]?.label;
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Probe enabled={false} />);
    });
    expect(reads).toBe(0);
    await act(async () => tree?.update(<Probe enabled />));
    expect(label).toBe("Notes");
    await act(async () => tree?.update(<Probe enabled />));
    expect(reads).toBe(1);
  } finally {
    await act(async () => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});

test("an inactive retained tree waits for visibility before reading a new owner or its children", async () => {
  const workbench = createWorkbench();
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let reads = 0;
  let children = 0;
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: {
      kind: "tree",
      getBody: () => {
        reads++;
        return [{ id: "group", nodes: [{ id: "folder", label: "Folder", collapsible: true }] }];
      },
      getChildren: () => {
        children++;
        return [];
      },
    },
  });
  const Probe = ({ visible }: { visible: boolean }) => {
    useTreeController({ workbench, treeViewId: "files", visible });
    return null;
  };
  let tree: ReactTestRenderer | undefined;
  try {
    getWorkbenchRenderers(workbench).setNodeExpanded("files", "folder", true);
    await act(async () => {
      tree = create(<Probe visible={false} />);
    });
    expect([reads, children]).toEqual([0, 0]);
    await act(async () => tree?.update(<Probe visible />));
    expect([reads, children]).toEqual([1, 1]);
  } finally {
    await act(async () => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});

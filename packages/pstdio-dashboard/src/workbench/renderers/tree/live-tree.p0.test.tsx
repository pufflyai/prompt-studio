import { expect, jest, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { useTreeData } from "./use-tree-data";

test("a live sidebar refreshes its contributing view when the remote changes", async () => {
  const workbench = createWorkbench();
  const owner = { kind: "page", id: "ticket", extensionId: "planner" } as const;
  const resource = { type: "run", id: "one", metadata: { liveStatus: true } };
  let status = "Running";
  workbench.views.registerView({
    id: "links",
    title: "Links",
    body: {
      kind: "tree",
      getBody: () => [{ id: "runs", nodes: [{ id: "run", label: status, resource }] }],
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
    expect(label).toBe("Completed");
  } finally {
    await act(async () => tree?.unmount());
    jest.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});

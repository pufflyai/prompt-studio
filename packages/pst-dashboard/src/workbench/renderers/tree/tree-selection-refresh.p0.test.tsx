import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type TreeNode, type TreeViewSection } from "../../model";
import { harness, navigate } from "../../model/controllers/composition/placement-lifecycle-test-support";
import { useTreeData } from "./use-tree-data";

test("opening a nested document retains expanded rows throughout its tree refresh", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const held = Promise.withResolvers<TreeViewSection[]>();
  const folder = { id: "folder", label: "Folder", collapsible: true };
  let roots = 0;
  workbench.views.registerView({
    id: "files",
    title: "Files",
    body: {
      kind: "tree",
      getReadKey: (ctx) => String(ctx.resource?.metadata?.path),
      getBody: () => (++roots === 1 ? [{ id: "files", nodes: [folder] }] : held.promise),
      getChildren: (node) =>
        node.id === "folder"
          ? [{ id: "nested", label: "Nested", collapsible: true }]
          : [{ id: "document", label: "Document" }],
    },
  });
  let value: ReturnType<typeof useTreeData> | undefined;
  const snapshots: string[][] = [];
  const Capture = ({ path, workspace = "one" }: { path: string; workspace?: string }) => {
    value = useTreeData(workbench, "files", { resource: { type: "workspace", id: workspace, metadata: { path } } });
    const ids = (nodes: TreeNode[]): string[] => nodes.flatMap((node) => [node.id, ...ids(node.children ?? [])]);
    snapshots.push(value.body.flatMap((section) => ids(section.nodes)));
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Capture path="first" />);
    });
    await act(async () => {
      getWorkbenchRenderers(workbench).setNodeExpanded("files", "folder", true);
      getWorkbenchRenderers(workbench).setNodeExpanded("files", "nested", true);
    });
    expect(snapshots.at(-1)).toEqual(["folder", "nested", "document"]);
    snapshots.length = 0;
    await act(async () => renderer!.update(<Capture path="folder/nested/document" />));
    expect(value?.loading).toBe(true);
    expect(snapshots.every((ids) => ids.includes("document"))).toBe(true);
    await act(async () => held.resolve([{ id: "files", nodes: [folder] }]));
    expect(value?.loading).toBe(false);
    expect(snapshots.every((ids) => ids.includes("document"))).toBe(true);
    snapshots.length = 0;
    await act(async () => renderer!.update(<Capture path="other" workspace="two" />));
    expect(snapshots[0]).toEqual([]);
  } finally {
    held.resolve([]);
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("switching session routes retains the row data and child loader used to build the subnav", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = harness();
  const sections = [{ id: "sessions", nodes: [{ id: "folder", label: "Folder", collapsible: true }] }];
  let loadedFor: string | undefined;
  workbench.views.registerView({
    id: "sessions",
    title: "Sessions",
    body: {
      kind: "tree",
      getBody: () => sections,
      getChildren: () => {
        loadedFor = workbench.pages.store.getState().location?.resource?.id;
        return [];
      },
    },
  });
  let value!: ReturnType<typeof useTreeData>;
  const Capture = () => {
    value = useTreeData(workbench, "sessions");
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await workbench.navigation.openTarget(navigate("first"));
    await act(async () => {
      renderer = create(<Capture />);
    });
    const first = value;
    await act(async () => {
      await workbench.navigation.openTarget(navigate("second"));
    });
    expect(value.body).toBe(first.body);
    expect(value.loadChildren).toBe(first.loadChildren);
    await act(async () => first.loadChildren(first.body[0].nodes[0]));
    expect(loadedFor).toBe("second");
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

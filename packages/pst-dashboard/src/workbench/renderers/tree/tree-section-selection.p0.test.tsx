import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { useTreeSelection } from "./use-tree-selection";

test("the row of an extension page's default section is selected when the address names no section", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const page = { kind: "page", extensionId: "example.parcels", id: "depot" } as const;
  const view = { kind: "view", extensionId: "example.parcels", id: "depot" } as const;
  const tab = (id: string) => ({ id, title: id, viewId: `example.parcels.view.${id}` });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({
    id: "example.parcels.view.depot",
    title: "Depot",
    body: { kind: "tabs", default: "routes", tabs: [tab("parcels"), tab("routes")] },
  });
  workbench.views.registerView({
    id: "tree",
    title: "Pages",
    body: { kind: "tree", getBody: () => [], getChildren: () => [] },
  });
  workbench.pages.registerPage({
    id: "example.parcels.page.depot",
    ref: page,
    title: "Depot",
    path: "depot",
    modeId: "project",
    main: { kind: "view", view, cardinality: "one", presentation: "page" },
    slots: [],
  });
  let selected: ReturnType<typeof useTreeSelection>;
  const Capture = (props: { tab?: string }) => {
    selected = useTreeSelection(workbench, "tree", {
      sections: [
        {
          id: "pages",
          nodes: ["parcels", "routes"].map((id) => ({ id, label: id, target: { kind: "page", page, tab: id } })),
        },
      ],
      childrenByNodeId: {},
      activeLocation: { page, tab: props.tab },
    });
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    expect(selected).toBe("routes");
    await act(async () => renderer!.update(<Capture tab="parcels" />));
    expect(selected).toBe("parcels");
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

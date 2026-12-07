import { ProgressButton } from "@pstdio/ui";
import { createWorkbench, type TreeViewSection } from "pstdio-dashboard/testing";
import { WorkbenchThemeProvider, WorkbenchTreeView } from "pstdio-dashboard/testing/react";
import { type ComponentType, useEffect, useState } from "react";

// Import the public build so this preview exercises the production React compiler.
const createHistory = () => {
  const workbench = createWorkbench();
  const root = Promise.withResolvers<TreeViewSection[]>();
  const page = Promise.withResolvers<void>();
  let released = false;
  let paused = false;
  const sections = (): TreeViewSection[] => [
    {
      id: "history",
      nodes: Array.from({ length: 20 }, (_, index) => ({
        id: `session-${index}`,
        label: index === 0 ? `Account ${paused ? "paused" : "running"}` : `Session ${index + 1}`,
      })),
      nextPage: async (signal) => {
        await page.promise;
        signal.throwIfAborted();
        return { nodes: [{ id: "older", label: "Older session" }] };
      },
    },
  ];
  workbench.views.registerView({
    id: "compiled-history",
    title: "Compiled history",
    body: { kind: "tree", getBody: () => (released ? sections() : root.promise), getChildren: () => [] },
  });
  return {
    workbench,
    accept() {
      released = true;
      root.resolve(sections());
    },
    finish: () => page.resolve(),
    toggle() {
      paused = !paused;
      workbench.views.refreshView("compiled-history");
    },
    dispose() {
      root.resolve([]);
      page.resolve();
      void workbench.dispose();
    },
  };
};

const History = () => {
  const [history] = useState(createHistory);
  useEffect(() => () => history.dispose(), [history]);
  return (
    <div className="pstdio-stack" style={{ height: "24rem", width: "20rem", gap: "var(--pstdio-space-xs)" }}>
      <div className="pstdio-row" style={{ flexShrink: 0 }}>
        <ProgressButton onClick={() => history.accept()}>Accept history</ProgressButton>
        <ProgressButton onClick={() => history.finish()}>Finish page</ProgressButton>
        <ProgressButton onClick={() => history.toggle()}>Toggle account</ProgressButton>
      </div>
      <WorkbenchTreeView workbench={history.workbench} treeViewId="compiled-history" />
    </div>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Compiled history updates",
  component: History,
  description: "Accepted roots, continuation pages and refreshed rows through the public production build.",
  decorators: [
    (Story: ComponentType) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
};
export default meta;
export const CompiledHistory = { id: "workbench-tree-compiled-history" };

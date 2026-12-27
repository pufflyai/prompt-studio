import { expect, test } from "bun:test";
import { workbenchModes } from "pst-api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { ModeChromeView } from "./mode-chrome";

test.each([
  { mode: "mail", region: "sidenav", returns: true },
  { mode: "mail", region: "status", returns: false },
  { mode: workbenchModes.project.id, region: "sidenav", returns: false },
] as const)("the $region of $mode offers the way back to the project: $returns", ({ mode, region, returns }) => {
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: workbenchModes.project.id, label: "Project", activate() {} });
  workbench.modes.registerMode({ id: "mail", label: "Mail", activate() {} });
  workbench.views.registerView({
    id: "mailboxes",
    title: "Mailboxes",
    body: { kind: "react", render: () => <span>Mailboxes</span> },
  });
  // Rendering to a string reads a store's first state.
  const pages = { ...workbench.pages.store.getState(), projectId: "project-1", activeModeId: mode };
  workbench.pages.store.getInitialState = () => pages;
  const markup = renderToStaticMarkup(
    <WorkbenchThemeProvider>
      <ModeChromeView workbench={workbench} region={region} viewId="mailboxes" />
    </WorkbenchThemeProvider>,
  );
  expect(markup).toContain("Mailboxes");
  expect(markup.includes("Back to project")).toBe(returns);
});

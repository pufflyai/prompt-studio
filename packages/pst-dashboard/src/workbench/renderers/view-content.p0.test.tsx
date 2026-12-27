import { expect, test } from "bun:test";
import { ViewLayout } from "@pstdio/ui";
import { viewParts } from "pst-api-contracts/extension-kernel";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createWorkbench,
  getWorkbenchRenderers,
  resourceContextMenuPath,
  type WorkbenchPanelRenderInput,
  type WorkbenchRegion,
} from "../model";
import { workbenchSingleTabContextKey } from "../model/workbench-built-ins";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { ViewContent } from "./view-content";

test("the mounted view owns composition, including a companion header on another view's placement", () => {
  const workbench = createWorkbench();
  const input = { workbench, instance: { viewId: "owner" } } as WorkbenchPanelRenderInput;
  for (const [name, names] of Object.entries(viewParts)) {
    if (name === "card") continue;
    const kind = name as Exclude<keyof typeof viewParts, "card">;
    const layout = [...names].reverse();
    const parts = Object.fromEntries(names.map((name) => [name, `[${name}]`]));
    const registration = workbench.views.registerView({
      id: name,
      title: name,
      presentation: { kind, layout },
      body: {
        kind: "react",
        render: () => <ViewLayout name={kind} parts={parts as Record<(typeof names)[number], string>} />,
      },
    });
    const binding = getWorkbenchRenderers(workbench).getRenderer(name)!;
    expect(renderToStaticMarkup(<ViewContent input={input} binding={binding} />)).toBe(
      layout.map((part) => `[${part}]`).join(""),
    );
    registration.dispose();
    expect(workbench.views.getView(name)).toBeUndefined();
  }
});

test("the mounted composition preserves authored order, nested controls and both panel edges", () => {
  const workbench = createWorkbench();
  const command = { kind: "command" as const, id: "run" };
  workbench.commands.registerCommand({ id: "owner.command.run", label: "Run" }, { execute() {} });
  const action = (label: string) => ({
    kind: "action" as const,
    command,
    subject: "view" as const,
    label,
    layout: ["icon", "label"],
  });
  const panel = (side: "left" | "right") => ({
    kind: "panel" as const,
    id: side,
    view: { kind: "view" as const, id: side },
    side,
    defaultOpen: true,
  });
  for (const name of ["left", "right", "main"]) {
    const children =
      name === "main"
        ? [action("First"), panel("left"), { kind: "body" as const }, action("Last"), panel("right")]
        : [action(`Nested ${name}`), { kind: "body" as const }];
    workbench.views.registerView({
      id: `owner.view.${name}`,
      title: name,
      content: { extensionId: "owner", children },
      body: { kind: "react", render: () => <span>{`${name} body`}</span> },
    });
  }
  const id = "owner.view.main";
  const input = {
    workbench,
    panel: { region: "main" },
    instance: { viewId: id, instanceId: "instance" },
  } as WorkbenchPanelRenderInput;
  const binding = getWorkbenchRenderers(workbench).getRenderer(id)!;
  const html = renderToStaticMarkup(
    <WorkbenchThemeProvider>
      <ViewContent binding={binding} input={input} />
    </WorkbenchThemeProvider>,
  );
  expect(html).toContain("Nested left");
  expect(html).toContain("Nested right");
  expect(html).toContain("main body");
  expect(html.indexOf("First")).toBeLessThan(html.indexOf("main body"));
  expect(html.indexOf("Last")).toBeGreaterThan(html.indexOf("main body"));
  expect(workbench.viewMenus.listViewMenus()).toEqual([]);
});

test("a panel opens at the width its view declares", () => {
  const workbench = createWorkbench();
  const show = (size?: { defaultPx: number }) => {
    const id = size ? "owner.view.sized" : "owner.view.plain";
    workbench.views.registerView({
      id,
      title: id,
      content: {
        extensionId: "owner",
        children: [
          { kind: "body" },
          { kind: "panel", id: "side", side: "right", defaultOpen: true, size, view: { kind: "view", id: "details" } },
        ],
      },
      body: { kind: "react", render: () => <span>body</span> },
    });
    return renderToStaticMarkup(
      <WorkbenchThemeProvider>
        <ViewContent
          binding={getWorkbenchRenderers(workbench).getRenderer(id)!}
          input={
            {
              workbench,
              panel: { region: "main" },
              instance: { viewId: id, instanceId: "instance" },
            } as WorkbenchPanelRenderInput
          }
        />
      </WorkbenchThemeProvider>,
    );
  };
  workbench.views.registerView({
    id: "owner.view.details",
    title: "Details",
    body: { kind: "react", render: () => <span>details</span> },
  });
  expect(show()).toContain('aria-valuenow="320"');
  expect(show({ defaultPx: 220 })).toContain('aria-valuenow="220"');
});

test("reused default-open descendants have a bounded number of mounted bodies", () => {
  const workbench = createWorkbench();
  let mounted = 0;
  for (let level = 0; level < 9; level++) {
    const panels = (["left", "left", "right"] as const).map((side, index) => ({
      kind: "panel" as const,
      id: String(index),
      side,
      defaultOpen: true,
      view: { kind: "view" as const, id: String(level + 1) },
    }));
    workbench.views.registerView({
      id: `owner.view.${level}`,
      title: String(level),
      content: { extensionId: "owner", children: [{ kind: "body" }, ...panels] },
      body: {
        kind: "react",
        render: () => {
          mounted++;
          return null;
        },
      },
    });
  }
  const id = "owner.view.0";
  const input = {
    workbench,
    panel: { region: "main" },
    instance: { viewId: id, instanceId: "instance" },
  } as WorkbenchPanelRenderInput;
  const binding = getWorkbenchRenderers(workbench).getRenderer(id)!;
  renderToStaticMarkup(
    <WorkbenchThemeProvider>
      <ViewContent binding={binding} input={input} />
    </WorkbenchThemeProvider>,
  );
  expect(mounted).toBe(31);
});

test("companions and popovers show their own controls without repeating the page's resource actions", () => {
  const workbench = createWorkbench();
  const resource = { type: "workspace", id: "one", extensionId: "pstdio" };
  for (const name of ["refresh", "archive", "old"])
    workbench.commands.registerCommand({ id: `owner.command.${name}`, label: name }, { execute() {} });
  const id = "owner.view.page";
  for (const [name, action] of [
    ["page", { command: { kind: "command" as const, id: "refresh" }, subject: "view" as const }],
    [
      "other",
      {
        command: { kind: "command" as const, id: "archive" },
        subject: { kind: "resource-kind" as const, extensionId: "pstdio", id: "workspace" },
      },
    ],
  ] as const)
    workbench.views.registerView({
      id: `owner.view.${name}`,
      title: name,
      content: { extensionId: "owner", children: [{ kind: "action", layout: ["label"], ...action }, { kind: "body" }] },
      body: { kind: "react", render: () => null },
    });
  workbench.layout.registerMenuItem(resourceContextMenuPath("workspace"), {
    id: "old",
    commandId: "owner.command.old",
  });
  const shown = (region: WorkbenchRegion, input: Partial<WorkbenchPanelRenderInput> = {}) => {
    const html = renderToStaticMarkup(
      <WorkbenchThemeProvider>
        <ViewContent
          binding={getWorkbenchRenderers(workbench).getRenderer(id)!}
          input={{
            workbench,
            panel: { id, title: "Page", region, rendererId: id },
            instance: { instanceId: "tab", panelId: id, viewId: id, closable: true, resource },
            refresh() {},
            ...input,
          }}
        />
      </WorkbenchThemeProvider>,
    );
    return ["refresh", "archive", "data-view-resource-actions"].filter((name) => html.includes(name));
  };
  // The resource's own actions are in its tab's menu, never repeated in the view.
  expect(shown("side")).toEqual(["refresh"]);
  // Without a header there is no tab to open that menu from.
  workbench.modes.registerMode({ id: "bare", activate() {}, regionSettings: { side: { showHeader: false } } });
  workbench.modes.setActiveMode("bare");
  expect(shown("side")).toEqual(["refresh", "data-view-resource-actions"]);
  for (const region of ["main-right-menu", "side-bottom-menu", "overlay"] as const)
    expect(shown(region)).toEqual(["refresh"]);
  expect(shown("main", { statusBar: true, sizing: "bounded-height" })).toEqual(["refresh"]);
  // Main shows the earlier menu in its page location, which a detached window does not have.
  expect(shown("main")).toEqual(["refresh"]);
  workbench.context.set(workbenchSingleTabContextKey, true);
  expect(shown("main")).toEqual(["refresh", "data-view-resource-actions"]);
});

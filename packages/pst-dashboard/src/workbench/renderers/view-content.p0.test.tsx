import { expect, test } from "bun:test";
import { ViewLayout } from "@pstdio/ui";
import { viewParts } from "pst-api-contracts/extension-kernel";
import { renderToStaticMarkup } from "react-dom/server";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchPanelRenderInput } from "../model";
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

import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { resolveWebviewPageProps } from "./webview-page-props";

test("bound webviews read their page's location, defaults and params instead of Main's", () => {
  const workbench = createWorkbench();
  const page = { kind: "page" as const, id: "form", extensionId: "acme.tools" };
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  workbench.views.registerView({ id: "form", title: "Form", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "form",
    ref: page,
    path: "form",
    modeId: "project",
    params: { name: { type: "string", default: "New" }, limited: { type: "boolean", default: true } },
    view: { kind: "view", id: "form" },
  });
  const resource = { type: "folder", id: "one" };
  const section = { anchors: [{ id: "names", heading: "Names" }] };
  const props = resolveWebviewPageProps(workbench.pages.store.getState(), {
    resource,
    section,
    pageContext: { page, params: { name: "Draft" } },
  });
  expect(props).toEqual({
    pageLocation: { page, resource, section, params: { name: "Draft" } },
    pageParams: { name: "Draft", limited: true },
  });
  expect(resolveWebviewPageProps(workbench.pages.store.getState()).pageLocation).toBeUndefined();
});

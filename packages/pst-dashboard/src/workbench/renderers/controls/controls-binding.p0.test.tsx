import { afterEach, beforeEach, expect, test } from "bun:test";
import { ChakraProvider, ErrorBoundary, psTheme } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { lazy, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";
import { BoundView } from "../view-content";
import { WorkbenchControlsView } from "./controls-view";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
let workbench: WorkbenchCore;
let tree: ReactTestRenderer;

beforeEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  workbench = createWorkbench();
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  await workbench.dispose();
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
});

const content = (visible: boolean, renderParamField?: () => ReactNode) => {
  const panel = {
    id: "ticket.controls",
    title: "Ticket controls",
    region: "main-right-menu",
    rendererId: "ticket.controls",
  } as const;
  const renderer = getWorkbenchRenderers(workbench).getRenderer(panel.rendererId)!;
  const controls = (
    <BoundView
      binding={renderer}
      renderParamField={renderParamField}
      input={{
        workbench,
        visible,
        panel,
        instance: { instanceId: panel.id, panelId: panel.id, closable: false, title: panel.title },
        refresh: () => undefined,
      }}
    />
  );
  return (
    <ChakraProvider value={psTheme}>
      <ErrorBoundary fallback={<span>project failure</span>}>
        <input defaultValue="editor" />
        <SettingsPageContext value={{ workbench, title: panel.title }}>{controls}</SettingsPageContext>
      </ErrorBoundary>
    </ChakraProvider>
  );
};

test("controls that finish loading while hidden wait to read, then keep edits across hidden refreshes", async () => {
  let calls = 0;
  const registry = getWorkbenchRenderers(workbench);
  registry.registerControlsRenderer({
    id: "ticket.controls",
    title: "Ticket controls",
    executeQuery: () => {
      calls++;
      return { params: [{ id: "name", type: "text", name: "Name", singleLine: true, defaultValue: "initial" }] };
    },
    apply: () => undefined,
  });
  await act(async () => {
    tree = create(content(false));
  });
  const controls = tree.root.findByType(WorkbenchControlsView);
  expect(controls.props.contribution.id).toBe("ticket.controls");
  expect(controls.props.visible).toBe(false);
  expect(calls).toBe(0);
  await act(async () => tree.update(content(true)));
  expect(calls).toBe(1);
  const field = tree.root.findByType(ParamEditor);
  await act(async () => field.props.onChange("name", "my draft"));
  await act(async () => tree.update(content(false)));
  await act(async () => registry.refreshControlsRenderer("ticket.controls"));
  expect(calls).toBe(1);
  await act(async () => tree.update(content(true)));
  expect(calls).toBe(2);
  expect(tree.root.findByType(ParamEditor)).toBe(field);
  expect(field.props.defaultValues.name).toBe("my draft");
});

test("a failed controls import stays local and leaves the neighboring editor mounted", async () => {
  const loading = Promise.withResolvers<{ default: () => null }>();
  const Field = lazy(() => loading.promise);
  getWorkbenchRenderers(workbench).registerControlsRenderer({
    id: "ticket.controls",
    title: "Ticket controls",
    executeQuery: () => ({
      params: [{ id: "provider", type: "harness", name: "Provider", defaultValue: { harnessId: "" } }],
    }),
  });
  await act(async () => {
    tree = create(content(true, () => <Field />));
  });
  const editor = tree.root.findByType("input");
  await act(async () => loading.reject(new TypeError("Failed to fetch dynamically imported module")));
  expect(tree.root.findByType("input")).toBe(editor);
  expect(tree.root.findAllByProps({ role: "alert" }).length).toBeGreaterThan(0);
});

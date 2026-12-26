import { afterEach, beforeEach, expect, test } from "bun:test";
import { CommandOutcomeError } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";
import { installViewPanelPage } from "../view-panel-page.fixture";
import { WorkbenchControlsView } from "./controls-view";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
let core: WorkbenchCore;
let tree: ReactTestRenderer | undefined;
let restorePage: () => void;
beforeEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  restorePage = installViewPanelPage();
  core = createWorkbench();
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  await core.dispose();
  restorePage();
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
});

const rejection = new CommandOutcomeError({
  ok: false,
  status: "error",
  code: "handler_threw",
  reason: "Enter a title.",
} as ConstructorParameters<typeof CommandOutcomeError>[0]);

const mount = async () => {
  let title = "Poster";
  const registry = getWorkbenchRenderers(core);
  registry.registerControlsRenderer({
    id: "properties",
    title: "Properties",
    executeQuery: () => ({
      params: [{ id: "title", type: "text", name: "Title", singleLine: true, defaultValue: "" }],
      values: { title },
    }),
    updateValue: async ({ value }) => {
      if (value === "") throw rejection;
      title = String(value);
    },
  });
  await act(async () => {
    tree = create(
      <ChakraProvider value={psTheme}>
        <SettingsPageContext value={{ workbench: core, title: "Properties" }}>
          <WorkbenchControlsView
            workbench={core}
            contribution={registry.getControlsRenderer("properties")!}
            placement={{ instanceId: "one", panelId: "properties", closable: false }}
          />
        </SettingsPageContext>
      </ChakraProvider>,
    );
  });
  const editor = () => tree!.root.findByType(ParamEditor).props as ComponentProps<typeof ParamEditor>;
  return {
    editor,
    change: (value: string) =>
      act(async () => {
        editor().onChange?.("title", value);
      }),
    recovery: () => getWorkbenchOperations(getWorkbenchQueries(core)).getSnapshot().recovery,
    notices: () => core.notifications.listNotifications().map((notice) => notice.title),
  };
};

test("a rejected change returns to the saved value and explains itself beside its control only", async () => {
  const view = await mount();
  await view.change("");
  expect(view.editor().defaultValues).toEqual({ title: "Poster" });
  expect(view.editor().errors).toEqual({ title: "Enter a title." });
  expect(view.recovery()).toEqual([]);
  expect(view.notices()).toEqual([]);

  await view.change("Print");
  expect(view.editor().defaultValues).toEqual({ title: "Print" });
  expect(view.editor().errors).toEqual({});
});

test("a dismissed reason leaves the saved value in place", async () => {
  const view = await mount();
  await view.change("");
  await act(async () => view.editor().onDismissError?.("title"));
  expect(view.editor().errors).toEqual({});
  expect(view.editor().defaultValues).toEqual({ title: "Poster" });
});

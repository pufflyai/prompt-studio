import { describe, expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import type { ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";
import { WorkbenchControlsView } from "./controls-view";
import { installWorkbenchControlsRenderer } from "./install-controls-renderer";

describe("installWorkbenchControlsRenderer", () => {
  test("loads the current controls contribution on first presentation and reads it once", async () => {
    let calls = 0;
    const workbench = createWorkbench();

    installWorkbenchControlsRenderer(workbench);
    getWorkbenchRenderers(workbench).registerControlsRenderer({
      id: "ticket.controls",
      title: "Ticket controls",
      executeQuery: () => {
        calls++;
        return { params: [] };
      },
    });

    const renderer = getWorkbenchRenderers(workbench).getRenderer("ticket.controls");
    const rendered = renderer?.render({
      workbench,
      panel: workbench.layout.registerPanel({
        id: "ticket.controls",
        title: "Ticket controls",
        region: "main-right-menu",
        rendererId: "ticket.controls",
      }) as never,
      instance: {
        instanceId: "ticket.controls",
        panelId: "ticket.controls",
        closable: false,
        title: "Ticket controls",
      },
      refresh: () => undefined,
    }) as ReactNode;

    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    let tree: ReactTestRenderer | undefined;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    try {
      expect(calls).toBe(0);
      await act(async () => {
        tree = create(
          <ChakraProvider value={psTheme}>
            <SettingsPageContext value={{ workbench, title: "Ticket controls" }}>{rendered}</SettingsPageContext>
          </ChakraProvider>,
        );
      });
      const view = tree!.root.findByType(WorkbenchControlsView);
      expect(view.props.contribution.id).toBe("ticket.controls");
      expect(view.props.placement.instanceId).toBe("ticket.controls");
      expect(calls).toBe(1);
    } finally {
      await act(async () => tree?.unmount());
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
      await workbench.dispose();
    }
  });
});

import { describe, expect, test } from "bun:test";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { BoundView } from "../view-content";
import { WorkbenchControlsView } from "./controls-view";

describe("controls component binding", () => {
  test("renders the registered controls contribution", () => {
    const workbench = createWorkbench();

    getWorkbenchRenderers(workbench).registerControlsRenderer({
      id: "ticket.controls",
      title: "Ticket controls",
      executeQuery: () => ({ params: [] }),
    });

    const renderer = getWorkbenchRenderers(workbench).getRenderer("ticket.controls");
    const rendered = BoundView({
      binding: renderer!,
      input: {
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
      },
    }) as { type?: unknown; props?: { contribution?: { id: string } } };

    expect(rendered.type).toBe(WorkbenchControlsView);
    expect(rendered.props?.contribution?.id).toBe("ticket.controls");
  });
});

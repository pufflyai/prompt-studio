import { Box, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { defaultPageResourceCodec, serializeWorkbenchPageUrl } from "pstdio-api-contracts";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createMemoryWorkbenchPageLocationBrowser } from "../../../../model/controllers/page-location/page-location-memory";
import { createWorkbench, getWorkbenchRenderers } from "../../../../model/index";
import { WorkbenchFileRendererView } from "../../../../renderers/file/file-renderer-view";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

const projectId = "ticket-links";
const home = { kind: "page", extensionId: "pstdio", id: "home" } as const;
const ticketPage = { kind: "page", extensionId: "pstdio.planner", id: "ticket" } as const;
const canvasPage = { kind: "page", extensionId: "pstdio.canvas", id: "design" } as const;
const canvases = new Set(["checkout-flow", "settings"]);

const createFixture = () => {
  const w = createWorkbench({ defaultPage: home, pageLocationBrowser: createMemoryWorkbenchPageLocationBrowser() });
  w.modes.registerMode({ id: "project", activate() {} });
  w.pages.registerPage({ id: "home", ref: home, path: "", modeId: "project", main: { kind: "panels" }, slots: [] });
  for (const [ref, path, kind] of [
    [ticketPage, "tickets", "ticket"],
    [canvasPage, "canvases/design", "canvas"],
  ] as const) {
    w.views.registerView({ id: ref.id, title: ref.id, body: { kind: "react", render: () => null } });
    w.pages.registerPage({
      id: ref.id,
      ref,
      path,
      parentId: "home",
      modeId: "project",
      resource: { kinds: [{ kind: "resource-kind", extensionId: ref.extensionId, id: kind }] },
      main: { kind: "view", view: { kind: "view", id: ref.id }, cardinality: "one", presentation: "page" },
      slots: [],
    });
  }
  // The owner reports a deleted canvas as missing, while another canvas is still available.
  w.resources.registerKind({
    kind: "canvas",
    extensionId: "pstdio.canvas",
    label: "Canvas",
    lookup: async (resource) => (canvases.has(resource.id) ? resource : null),
  });
  w.pageLocations.boot(projectId);
  void w.navigation.openPage({ page: ticketPage, resource: { type: "ticket", id: "PS-1538" } });
  const link = (id: string) =>
    serializeWorkbenchPageUrl({
      projectId,
      location: { page: canvasPage, resource: { type: "canvas", id, extensionId: "pstdio.canvas" } },
      pages: w.pages.listPages(),
      resources: defaultPageResourceCodec,
    });
  const renderers = getWorkbenchRenderers(w);
  renderers.registerFileRenderer({
    id: "ticket-file",
    title: "Ticket",
    saveMode: "manual",
    documentKey: () => "ticket.md",
    load: () => ({
      fileName: "ticket.md",
      content: [
        "# Checkout redesign",
        "",
        `Design: [Open Canvas](${link("checkout-flow")})`,
        "",
        `Old design: [Deleted canvas](${link("removed-flow")})`,
        "",
        "Reference: [Example site](https://example.com/)",
      ].join("\n"),
    }),
    save: () => {},
  });
  return { w, contribution: renderers.getFileRenderer("ticket-file")! };
};

const TicketPageLinks = () => {
  const [{ w, contribution }] = useState(createFixture);
  useEffect(
    () => () => {
      void w.dispose();
    },
    [w],
  );
  const location = useSyncExternalStore(w.pages.store.subscribe, () => w.pages.store.getState().location);
  const notices = useSyncExternalStore(w.notifications.store.subscribe, () => w.notifications.store.getState());
  return (
    <WorkbenchThemeProvider>
      <Stack h="lg" gap="sm">
        <Text aria-label="Current page">{`${location?.page.id ?? ""} ${location?.resource?.id ?? ""}`.trim()}</Text>
        <Text aria-label="Notices">
          {Object.values(notices.notifications)
            .map((notice) => notice.message)
            .join(" ")}
        </Text>
        <Box flex="1" minH="0">
          <WorkbenchFileRendererView workbench={w} contribution={contribution} />
        </Box>
      </Stack>
    </WorkbenchThemeProvider>
  );
};

const meta = {
  title: "Product/Workbench/File editor/Ticket page links",
  component: TicketPageLinks,
  description: "Page links in a ticket open inside the workbench. A link to a deleted canvas keeps the ticket open.",
} satisfies CanvasMeta<typeof TicketPageLinks>;
export default meta;
type Story = CanvasFrame<typeof meta>;

export const InternalLinks: Story = {
  id: "ticket-page-links--internal-links",
};

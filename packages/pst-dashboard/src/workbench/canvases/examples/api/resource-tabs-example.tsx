import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import { useState } from "react";
import {
  createWorkbench,
  type ResourceRef,
  type WorkbenchCore,
  type WorkbenchPanelRegion,
} from "../../../public/index";
import { Workbench, WorkbenchThemeProvider } from "../../../public/react";

const documentPlacementId = "guide.document";
const newDocumentCommandId = "guide.new-document";
const documents = {
  alpha: {
    type: "document",
    id: "alpha",
    label: "Alpha.md",
  },
  beta: {
    type: "document",
    id: "beta",
    label: "Beta.md",
  },
  gamma: {
    type: "document",
    id: "gamma",
    label: "Gamma.md",
  },
} as const satisfies Record<string, ResourceRef>;
const openDocument = (
  workbench: WorkbenchCore,
  resource: ResourceRef,
  open: "pin" | "preview",
  region?: WorkbenchPanelRegion,
) => {
  const identity = workbench.shellPlacements.openPlacement({
    placementId: documentPlacementId,
    resource,
    title: resource.label,
    open,
    region,
  });
  return identity;
};
const DocumentLauncher = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  return (
    <Stack gap="md" p="lg">
      <Stack gap="xs">
        <Text textStyle="heading/M">Resource tabs</Text>
        <Text color="fg.muted">Pinned documents stay open. The next preview replaces the unpinned one.</Text>
      </Stack>
      <Stack gap="sm" borderWidth="1px" borderColor="border.subtle" p="md">
        <HStack gap="sm" flexWrap="wrap">
          <Button size="sm" onClick={() => void workbench.commands.executeCommand(newDocumentCommandId)}>
            New document
          </Button>
          <Button size="sm" onClick={() => openDocument(workbench, documents.alpha, "preview")}>
            Preview Alpha
          </Button>
          <Button size="sm" onClick={() => openDocument(workbench, documents.beta, "preview")}>
            Preview Beta
          </Button>
          <Button size="sm" onClick={() => openDocument(workbench, documents.gamma, "preview")}>
            Preview Gamma
          </Button>
          <Button size="sm" variant="outline" onClick={() => openDocument(workbench, documents.alpha, "pin")}>
            Pin Alpha
          </Button>
          <Button size="sm" variant="outline" onClick={() => openDocument(workbench, documents.beta, "pin")}>
            Pin Beta
          </Button>
        </HStack>
      </Stack>
    </Stack>
  );
};
export const createResourceTabsWorkbench = () => {
  const workbench = createWorkbench({ regionSettings: { secondary: { alwaysShowTabs: true } } });
  let nextDocumentNumber = 1;
  workbench.commands.registerCommand(
    { id: newDocumentCommandId, label: "New document" },
    {
      execute: (_args, context) => {
        const number = nextDocumentNumber++;
        return openDocument(
          workbench,
          { type: "document", id: `new-${number}`, label: `Document ${number}.md` },
          "pin",
          context?.region,
        );
      },
    },
  );
  workbench.views.registerView({
    id: "guide.documents",
    title: "Documents",
    body: {
      kind: "react",
      render: ({ workbench }) => <DocumentLauncher workbench={workbench} />,
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "guide.documents",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "guide.documents",
      },
    },
    region: "main",
  });
  workbench.views.registerView({
    id: "guide.document-view",
    title: "Document",
    body: {
      kind: "react",
      render: ({ instance }) => (
        <Stack gap="sm" p="lg">
          <Text textStyle="heading/M">{instance.resource?.label}</Text>
          <Text color="fg.muted">{resourceKey(instance.resource)}</Text>
        </Stack>
      ),
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: documentPlacementId,
    item: {
      kind: "binding",
      binding: {
        kinds: [
          {
            kind: "resource-kind",
            id: "document",
          },
        ],
        view: {
          kind: "view",
          id: "guide.document-view",
        },
        add: { kind: "command", target: { command: { kind: "command", id: newDocumentCommandId } } },
      },
    },
    region: "secondary",
  });
  return workbench;
};
export const ResourceTabsExample = () => {
  const [workbench] = useState(createResourceTabsWorkbench);
  return (
    <WorkbenchThemeProvider>
      <Box h="480px" minH="360px" borderWidth="1px" borderColor="border.subtle" overflow="hidden">
        <Workbench workbench={workbench} />
      </Box>
    </WorkbenchThemeProvider>
  );
};

import { Button, Center, Flex } from "@chakra-ui/react";
import { EmptyState, WindowTitleBar } from "@pstdio/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import type { DesktopProjectTabsController, DesktopProjectWorkbench } from "../desktop-project-tabs-controller";

interface DesktopProjectRecoveryProps {
  controller: DesktopProjectTabsController;
  entry: DesktopProjectWorkbench;
  children?: ReactNode;
  platform: string;
  storage?: WorkbenchStorageLike;
  visible: boolean;
}

export const ProjectRecoveryMessage = (props: { canSwitch: boolean; retry: () => void; children?: ReactNode }) => {
  const { canSwitch, children, retry } = props;
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => retryButton.current?.focus(), []);
  return (
    <Center as="main" flex="1" p="md">
      <EmptyState
        role="alert"
        title="This project couldn’t open"
        description={canSwitch ? "Try opening it again or switch to another project." : undefined}
      >
        <Button ref={retryButton} onClick={retry}>
          Retry project
        </Button>
        {children}
      </EmptyState>
    </Center>
  );
};

export const DesktopProjectRecovery = (props: DesktopProjectRecoveryProps) => {
  const { children, controller, entry, platform, storage, visible } = props;
  const { t: translate } = useTranslation("workbench");
  const projects = !visible || entry.projectId ? [] : controller.getProjectIds();
  const rows = useCollectionSelection({ tables: ["projects"], rowIds: projects, fields: ["name"] });
  if (!visible) return null;
  const names = new Map(rows.map((row) => [row.id, row.name]));
  return (
    <WorkbenchThemeProvider themeStorage={storage}>
      <Flex direction="column" h="100dvh" minW="0" bg="bg" color="fg">
        <WindowTitleBar platform={platform}>
          {entry.projectId && (
            <Button variant="ghost" size="xs" onClick={() => controller.clear()}>
              {translate("switchProject")}
            </Button>
          )}
        </WindowTitleBar>
        <ProjectRecoveryMessage
          canSwitch={Boolean(entry.projectId || projects.length)}
          retry={() => controller.retry(entry)}
        >
          {projects.length > 0 && (
            <Flex
              direction="column"
              maxH="50dvh"
              overflowY="auto"
              gap="xs"
              role="group"
              aria-label={translate("switchProject")}
            >
              {projects.map((id) => {
                const name = names.get(id);
                return (
                  <Button key={id} variant="ghost" disabled={!names.has(id)} onClick={() => controller.select(id)}>
                    {typeof name === "string" && name ? name : translate("project")}
                  </Button>
                );
              })}
            </Flex>
          )}
        </ProjectRecoveryMessage>
        {children}
      </Flex>
    </WorkbenchThemeProvider>
  );
};

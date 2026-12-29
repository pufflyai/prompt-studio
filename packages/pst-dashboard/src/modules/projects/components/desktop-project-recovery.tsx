import { Button, Center, Flex } from "@chakra-ui/react";
import { EmptyState, WindowTitleBar } from "@pstdio/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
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

export const ProjectRecoveryMessage = (props: { canSwitch: boolean; retry: () => void }) => {
  const { canSwitch, retry } = props;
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
      </EmptyState>
    </Center>
  );
};

export const DesktopProjectRecovery = (props: DesktopProjectRecoveryProps) => {
  const { children, controller, entry, platform, storage, visible } = props;
  const { t: translate } = useTranslation("workbench");
  if (!visible) return null;
  const fallback = entry.projectId ? undefined : controller.recoveryProjectId();
  const canSwitch = Boolean(entry.projectId || fallback);
  return (
    <WorkbenchThemeProvider themeStorage={storage}>
      <Flex direction="column" h="100dvh" minW="0" bg="bg" color="fg">
        <WindowTitleBar platform={platform}>
          {canSwitch && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => (fallback ? controller.select(fallback) : controller.clear())}
            >
              {translate("switchProject")}
            </Button>
          )}
        </WindowTitleBar>
        <ProjectRecoveryMessage canSwitch={canSwitch} retry={() => controller.retry(entry)} />
        {children}
      </Flex>
    </WorkbenchThemeProvider>
  );
};

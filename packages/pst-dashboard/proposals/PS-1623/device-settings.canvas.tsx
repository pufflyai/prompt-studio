import { Box, Stack, Text } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExtensionOAuthConnectionControls } from "../../src/modules/extensions/components/extension-oauth-connection-controls";
import { createWorkbench } from "../../src/workbench/model";
import {
  createWorkbenchSettingsModule,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "../../src/workbench/shell/settings/settings-module";
import { WorkbenchThemeProvider } from "../../src/workbench/shell/theme/workbench-theme-provider";
import { Workbench } from "../../src/workbench/shell/workbench/workbench";

export default {
  title: "Proposals/PS-1623 Sign in from extension settings",
  description:
    "Open Device Demo in Settings, choose Connect, then cancel. The code is a sample and the provider link is a placeholder.",
  fullscreen: true,
};

const Connection = () => {
  const { t } = useTranslation("projects");
  const [pending, setPending] = useState(false);
  return (
    <Stack p="lg" gap="sm">
      <Text textStyle="label/S/medium">{t("projectSettings.extensionsPanel.connections.title")}</Text>
      <Text textStyle="paragraph/XS/regular" color="fg.muted">
        {t("projectSettings.extensionsPanel.connections.description")}
      </Text>
      <ExtensionOAuthConnectionControls
        label="GitHub"
        status={pending ? "authorizing" : "disconnected"}
        userCode={pending ? "ABCD-EFGH" : undefined}
        authorizationUrl={pending ? "#sample-provider" : undefined}
        onConnect={() => setPending(true)}
        onDisconnect={() => setPending(false)}
      />
    </Stack>
  );
};

export const DeviceSettings = () => {
  const [workbench] = useState(() => createWorkbench());
  useEffect(() => {
    const settings = workbench.registerModule(
      createWorkbenchSettingsModule({ resolveScopeId: () => "sample-project" }),
    );
    const demo = workbench.registerModule({
      id: "demo.device-demo",
      activate(ctx) {
        ctx.settings.registerSection({ id: "extensions", title: "Extensions", order: 25 });
        ctx.views.registerView({
          id: "demo.connections",
          title: "Connections",
          body: { kind: "react", render: () => <Connection /> },
        });
        ctx.settings.registerPanel({
          id: "demo.device-demo.connections",
          title: "Device Demo",
          extension: { id: "demo.device-demo", title: "Device Demo" },
          section: "extensions",
          scope: "project",
          kind: "view",
          viewId: "demo.connections",
        });
      },
    });
    void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID);
    return () => {
      demo.dispose();
      settings.dispose();
    };
  }, [workbench]);
  return (
    <WorkbenchThemeProvider>
      <Box height="100vh">
        <Workbench workbench={workbench} />
      </Box>
    </WorkbenchThemeProvider>
  );
};

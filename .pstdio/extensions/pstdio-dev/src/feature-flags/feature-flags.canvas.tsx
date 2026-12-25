import { Box, Stack } from "@chakra-ui/react";
import { Wrench } from "lucide-react";
import { useState } from "react";
import { StatusWidget } from "../webview/status-widget";
import { hasFeatureFlags } from "./definitions";
import { FeatureFlags } from "./feature-flags";

export default { title: "Extensions/Prompt Studio Dev/Dev tools", component: FeatureFlags };

export const Widget = () => {
  const [flags, setFlags] = useState({
    notifications_enabled: true,
    machine_tokens_enabled: false,
    teams_enabled: false,
    managed_extensions_enabled: false,
    sessions_widget_enabled: false,
  });
  const control = (key: keyof typeof flags) => ({
    onChange: (checked: boolean) => setFlags((current) => ({ ...current, [key]: checked })),
  });
  if (!hasFeatureFlags) return null;
  return (
    <Stack gap="xs" align="end">
      <Box w="performance-popover" bg="bg">
        <FeatureFlags
          t={(key, fallback) => fallback ?? key}
          flags={flags}
          controls={{
            notifications_enabled: control("notifications_enabled"),
            machine_tokens_enabled: control("machine_tokens_enabled"),
            teams_enabled: control("teams_enabled"),
            managed_extensions_enabled: control("managed_extensions_enabled"),
            sessions_widget_enabled: control("sessions_widget_enabled"),
          }}
          onRetry={() => {}}
          onRestartTour={() => {}}
        />
      </Box>
      <Box h="8">
        <StatusWidget icon={<Wrench size="1em" />} label="Dev tools" />
      </Box>
    </Stack>
  );
};

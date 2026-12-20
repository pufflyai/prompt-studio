import { Box, Stack } from "@chakra-ui/react";
import { Flag } from "lucide-react";
import { useState } from "react";
import { StatusWidget } from "../webview/status-widget";
import { hasFeatureFlags } from "./definitions";
import { FeatureFlags } from "./feature-flags";

export default { title: "Extensions/Prompt Studio Dev/Feature flags", component: FeatureFlags };

export const Widget = () => {
  const [flags, setFlags] = useState({
    teams_enabled: false,
    managed_extensions_enabled: false,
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
            teams_enabled: control("teams_enabled"),
            managed_extensions_enabled: control("managed_extensions_enabled"),
          }}
          onRetry={() => {}}
        />
      </Box>
      <Box h="8">
        <StatusWidget icon={<Flag size="1em" />} label="Flags" />
      </Box>
    </Stack>
  );
};

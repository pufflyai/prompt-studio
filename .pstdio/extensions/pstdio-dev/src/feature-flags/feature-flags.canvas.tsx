import { Box } from "@chakra-ui/react";
import { useState } from "react";
import { FeatureFlags } from "./feature-flags";

export default { title: "Extensions/Prompt Studio Dev/Feature flags", component: FeatureFlags };

export const Widget = () => {
  const [flags, setFlags] = useState({
    notifications_enabled: true,
    machine_tokens_enabled: false,
    teams_enabled: false,
    managed_extensions_enabled: false,
  });
  const control = (key: keyof typeof flags) => ({
    onChange: (checked: boolean) => setFlags((current) => ({ ...current, [key]: checked })),
  });
  return (
    <Box w="performance-popover">
      <FeatureFlags
        t={(key, fallback) => fallback ?? key}
        flags={flags}
        controls={{
          notifications_enabled: control("notifications_enabled"),
          machine_tokens_enabled: control("machine_tokens_enabled"),
          teams_enabled: control("teams_enabled"),
          managed_extensions_enabled: control("managed_extensions_enabled"),
        }}
        onRetry={() => {}}
      />
    </Box>
  );
};

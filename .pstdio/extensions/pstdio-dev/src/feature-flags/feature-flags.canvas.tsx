import { Box, Stack } from "@chakra-ui/react";
import { Wrench } from "lucide-react";
import { useState } from "react";
import type { TourChoice } from "../tour/model";
import { StatusWidget } from "../webview/status-widget";
import { hasFeatureFlags } from "./definitions";
import { FeatureFlags } from "./feature-flags";

export default { title: "Extensions/Prompt Studio Dev/Dev tools", component: FeatureFlags };

const DevTools = ({ tours }: { tours: TourChoice[] }) => {
  const [flags, setFlags] = useState({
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
            teams_enabled: control("teams_enabled"),
            managed_extensions_enabled: control("managed_extensions_enabled"),
            sessions_widget_enabled: control("sessions_widget_enabled"),
          }}
          onRetry={() => {}}
          tours={tours}
          onStartTour={() => {}}
        />
      </Box>
      <Box h="8">
        <StatusWidget icon={<Wrench size="1em" />} label="Dev tools" />
      </Box>
    </Stack>
  );
};

export const Widget = () => <DevTools tours={[{ id: "single", seen: false }]} />;

export const SeveralTours = () => (
  <DevTools
    tours={[
      { id: "extensions", title: "Extensions open in a dialog", reference: "PS-101 · #201", seen: true },
      { id: "settings", title: "Extensions open in a dialog", reference: "PS-102 · #202", seen: false },
      { id: "workspace", title: "Simpler workspace settings", seen: false },
    ]}
  />
);

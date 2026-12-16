import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { SettingsPage } from "@pstdio/ui";
import { Bell, BellRing } from "lucide-react";
import { initialNotificationSettings } from "pstdio-api-contracts/desktop-notifications";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { DesktopNotificationSettings } from "./desktop-notifications";

const events = [
  ["question", "Agent needs input"],
  ["approval", "Approval required"],
  ["success", "Agent finished"],
  ["failure", "Agent failed"],
] as const;
const examples = {
  question: "Claude needs your input",
  approval: "Codex needs approval",
  success: "Codex finished",
  failure: "Claude ran into a problem",
  test: "Test notification",
};

interface PreviewArgs {
  permission: "ask" | "allowed" | "blocked" | "unsupported";
  example: (typeof events)[number][0];
  focus: "session" | "other" | "background";
}

interface SimulatedDesktopProps {
  sample: keyof typeof examples;
  show: boolean;
  sound: boolean;
  dismiss: () => void;
}

const SimulatedDesktop = (props: SimulatedDesktopProps) => {
  const { sample, show, sound, dismiss } = props;
  const testing = sample === "test";
  return (
    <Stack gap="xs" aria-live="polite">
      <Text textStyle="label/S/medium" color="fg.muted">
        Canvas only · Simulated desktop{sound ? " · Sound on" : ""}
      </Text>
      {show ? (
        <HStack bg="bg" gap="md" borderRadius="xl" borderWidth="1px" borderColor="border.subtle" p="md">
          <BellRing size="1.25em" />
          <Stack gap="2xs" flex="1">
            <Text textStyle="label/S/medium" color="fg.muted">
              Prompt Studio
            </Text>
            <Text textStyle="label/M/medium">{examples[sample]}</Text>
            <Text textStyle="body/S">{testing ? "Desktop notifications are on." : "Add dark mode · Website"}</Text>
          </Stack>
          {testing && (
            <Button size="xs" variant="ghost" onClick={dismiss}>
              Dismiss
            </Button>
          )}
        </HStack>
      ) : (
        <Text textStyle="body/S" color="fg.muted">
          No notification
        </Text>
      )}
    </Stack>
  );
};

const NotificationSettings = (props: PreviewArgs) => {
  const { permission, example, focus } = props;
  const [enabled, setEnabled] = useState(false);
  const [options, setOptions] = useState(initialNotificationSettings);
  const { mode } = options;
  const [testing, setTesting] = useState(false);
  const asking = permission === "ask" && !enabled;
  const available = permission === "allowed" || (permission === "ask" && enabled);
  const active = available && mode !== "never";
  const visible = mode === "always" || focus === "background" || (mode === "away" && focus !== "session");
  const sample = testing ? "test" : example;
  return (
    <Box h="100vh" overflow="auto" bg="bg.subtle" p="md">
      <Stack gap="md" maxW="34rem" mx="auto">
        <Box bg="bg" borderWidth="1px" borderColor="border.subtle" borderRadius="lg" h="29rem">
          <SettingsPage title="Notifications" icon={<Bell size="1em" />}>
            <DesktopNotificationSettings
              supported={permission !== "unsupported"}
              blocked={permission === "blocked"}
              settings={asking ? null : options}
              sources={new Map([["planner", "pstdio.planner"]])}
              save={(next) => {
                setOptions(next);
                setEnabled(true);
                setTesting(false);
              }}
              test={() => setTesting(true)}
            />
          </SettingsPage>
        </Box>
        <SimulatedDesktop
          sample={sample}
          show={active && (testing || (visible && options[example]))}
          sound={active && options.sound}
          dismiss={() => setTesting(false)}
        />
      </Stack>
    </Box>
  );
};

const themeStorage = { getItem: () => null, setItem: () => {} };
export default {
  title: "Settings/Desktop notifications",
  fullscreen: true,
  description:
    "Change system access, session event and focus in the Frame editor. The preview uses local state and simulated notifications.",
  decorators: [
    (Frame, { theme }) => (
      <WorkbenchThemeProvider defaultThemePreference={theme.id} themePreferences={[theme]} themeStorage={themeStorage}>
        <Frame />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta;

export const DesktopNotifications = {
  name: "Desktop notifications",
  render: (args: PreviewArgs) => <NotificationSettings key={args.permission} {...args} />,
  args: { permission: "allowed", example: "question", focus: "other" },
  controls: {
    permission: {
      type: "select" as const,
      label: "System access",
      options: [
        { value: "allowed", label: "Allowed" },
        { value: "ask", label: "First use" },
        { value: "blocked", label: "Blocked" },
        { value: "unsupported", label: "Unavailable" },
      ],
    },
    focus: {
      type: "select" as const,
      label: "Viewing",
      options: [
        { value: "session", label: "This session" },
        { value: "other", label: "Another session" },
        { value: "background", label: "Another app" },
      ],
    },
    example: {
      type: "select" as const,
      label: "Session event",
      options: events.map(([value, label]) => ({ value, label })),
    },
  },
};

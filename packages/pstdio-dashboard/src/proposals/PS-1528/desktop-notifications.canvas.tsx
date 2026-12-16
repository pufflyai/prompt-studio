import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { SettingsPage } from "@pstdio/ui";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { Bell, BellRing } from "lucide-react";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../../workbench/shell/theme/workbench-theme-provider";

const modes = [
  { id: "away", name: "When not viewing the session" },
  { id: "background", name: "When the app is in the background" },
  { id: "always", name: "Always" },
  { id: "never", name: "Never" },
];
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
  const [mode, setMode] = useState("away");
  const [options, setOptions] = useState({
    question: true,
    approval: true,
    success: true,
    failure: true,
    sound: false,
  });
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
            {asking && (
              <Stack gap="md" align="start">
                <Text textStyle="body/S">
                  Get alerts on this device when an agent needs you or finishes work. Session and project names may
                  appear on your lock screen.
                </Text>
                <Button size="sm" variant="primary" onClick={() => setEnabled(true)}>
                  Enable desktop notifications
                </Button>
              </Stack>
            )}
            {permission === "blocked" && (
              <Text textStyle="body/S">
                Notifications are blocked. Allow notifications for Prompt Studio in system settings, then return here.
              </Text>
            )}
            {permission === "unsupported" && (
              <Text textStyle="body/S">Desktop notifications are unavailable on this device.</Text>
            )}
            {available && (
              <Stack gap="0">
                <ParamEditorRow
                  param={{ type: "selection", id: "mode", name: "Notify me", options: modes, defaultValue: mode }}
                  onChange={(_, value) => {
                    if (typeof value === "string") setMode(value);
                    setTesting(false);
                  }}
                />
                {active && (
                  <>
                    {events.map(([id, name]) => (
                      <ParamEditorRow
                        key={id}
                        param={{ type: "boolean", id, name, defaultValue: options[id] }}
                        onChange={(_, value) => setOptions((prev) => ({ ...prev, [id]: value === true }))}
                      />
                    ))}
                    <Box my="sm" borderTopWidth="1px" borderColor="border.subtle" />
                    <ParamEditorRow
                      param={{ type: "boolean", id: "sound", name: "Play sound", defaultValue: options.sound }}
                      onChange={(_, value) => setOptions((prev) => ({ ...prev, sound: value === true }))}
                    />
                    <Button
                      alignSelf="start"
                      mx="sm"
                      mt="md"
                      size="sm"
                      variant="outline"
                      onClick={() => setTesting(true)}
                    >
                      Send test notification
                    </Button>
                  </>
                )}
              </Stack>
            )}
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
  title: "Proposals/PS-1528 Desktop notifications",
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

import { Popover, Portal, Text, useSlotRecipe } from "@chakra-ui/react";
import { PopoverHeader, psTheme, SimpleCard } from "@pstdio/ui";
import { Button } from "../components/themed-primitives";
import { CloudIcon, type CloudIconName } from "./cloud-icon";

const warningStates = new Set(["Offline", "Downloading 42%", "Downloading", "Needs attention", "Sign in again"]);
const states = ["Sign in", "Signing in…", "Signed in", "Synced", "Syncing…", "Local", ...warningStates];

const statusColor = (state: string) => {
  if (state === "Synced") return "fg.success";
  return warningStates.has(state) ? "fg.warning" : "fg.muted";
};

const statusIcon = (state: string): CloudIconName => {
  if (state === "Offline") return "wifi-off";
  if (state === "Local") return "cloud-off";
  if (state === "Syncing…") return "cloud-upload";
  if (state.startsWith("Downloading")) return "cloud-download";
  if (state === "Sign in" || state === "Sign in again") return "user-round-key";
  if (state === "Needs attention") return "triangle-alert";
  if (state === "Synced") return "circle-check";
  return "cloud";
};

interface CloudStatusProps {
  state: string;
  earlyAccess?: boolean;
  open?: boolean;
}

const CloudDetails = (props: CloudStatusProps) => {
  const { state, earlyAccess = true } = props;
  const connected = ["Synced", "Syncing…", "Downloading 42%", "Downloading"].includes(state);
  const signedIn = !["Sign in", "Signing in…", "Sign in again"].includes(state);
  let settingsPreview = "CloudSettingsConnected";
  if (!earlyAccess) settingsPreview = "CloudSettingsComingSoon";
  else if (state === "Local") settingsPreview = "CloudSettingsLocal";
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
      {earlyAccess && connected && (
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
          <Text textStyle="label/S/medium" color="fg.muted">
            Devices
          </Text>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <CloudIcon name="laptop" />
              <p>This Mac</p>
            </div>
            <p style={{ color: "var(--ui-muted-foreground)" }}>This device</p>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <CloudIcon name="monitor" />
              <p>Office Linux</p>
            </div>
            <p style={{ color: "var(--ui-muted-foreground)" }}>Online</p>
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
        <Text textStyle="label/S/medium" color="fg.muted">
          Account
        </Text>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
          <CloudIcon name="user-round" />
          <Text textStyle="paragraph/S/regular">{signedIn ? "Alex Morgan" : "Not signed in"}</Text>
        </div>
      </div>
      <Button size="sm" variant="outline" alignSelf="flex-start" asChild>
        <a href={`#canvas-item=${settingsPreview}`}>
          <CloudIcon name="settings" />
          Cloud settings
        </a>
      </Button>
    </div>
  );
};

const CloudStatus = (props: CloudStatusProps) => {
  const { state, earlyAccess = true, open = false } = props;
  const styles = useSlotRecipe({ recipe: psTheme.getSlotRecipe("popover") })({ variant: "widget" });
  return (
    <Popover.Root positioning={{ placement: "top-end" }} defaultOpen={open}>
      <Popover.Trigger asChild>
        <Button size="xs" variant="ghost-static" color={statusColor(state)}>
          <CloudIcon name={statusIcon(state)} />
          {state}
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content css={styles.content}>
            <PopoverHeader
              icon={<CloudIcon name="cloud" />}
              title={<Popover.Title>Prompt Studio Cloud</Popover.Title>}
            />
            <Popover.Body px="md" pb="sm">
              <CloudDetails state={state} earlyAccess={earlyAccess} />
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};

export const CloudStatusStates = () => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      gap: "var(--pstdio-space-lg)",
      padding: "var(--pstdio-space-xl)",
    }}
  >
    {states.map((state) => (
      <SimpleCard key={state}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingInline: "var(--pstdio-space-lg)",
            paddingBlock: "var(--pstdio-space-md)",
          }}
        >
          <Text textStyle="label/S/regular" color="fg.subtle">
            Workspace
          </Text>
          <CloudStatus state={state} />
        </div>
      </SimpleCard>
    ))}
  </div>
);

const CloudPopoverPreview = (props: CloudStatusProps) => {
  const { state, earlyAccess } = props;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--pstdio-space-md, 0.5rem)",
        padding: "var(--pstdio-space-xl)",
        height: "100%",
        justifyContent: "flex-end",
        alignItems: "flex-end",
      }}
    >
      <CloudStatus state={state} earlyAccess={earlyAccess} open />
    </div>
  );
};

export const CloudPopoverSynced = () => <CloudPopoverPreview state="Synced" />;
export const CloudPopoverOffline = () => <CloudPopoverPreview state="Offline" />;
export const CloudPopoverComingSoon = () => <CloudPopoverPreview state="Signed in" earlyAccess={false} />;

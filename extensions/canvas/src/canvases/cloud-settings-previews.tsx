import { Input, Stack, Text } from "@chakra-ui/react";
import {
  AlertMessage,
  DeleteConfirmationModal,
  ScrollArea,
  SettingsPage,
  SimpleCard,
  SimpleCardBody,
} from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { Button } from "../components/themed-primitives";
import { CloudIcon, type CloudIconName } from "./cloud-icon";

const SectionTitle = (props: { icon: CloudIconName; children: ReactNode }) => (
  <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
    <CloudIcon name={props.icon} />
    <Text textStyle="label/M/medium">{props.children}</Text>
  </div>
);

interface DeviceRowProps {
  name: string;
  current: boolean;
  onRemove: () => void;
  onRename: (name: string) => void;
}

const DeviceRow = (props: DeviceRowProps) => {
  const { name, current, onRemove, onRename } = props;
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(name);
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}
    >
      <CloudIcon name={current ? "laptop" : "monitor"} />
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)", flex: "1", minWidth: 0 }}>
        {renaming ? (
          <Input size="sm" aria-label="Device name" value={draft} onChange={(event) => setDraft(event.target.value)} />
        ) : (
          <p>{name}</p>
        )}
        <Text textStyle="label/S/regular" color="fg.muted">
          {current ? "This device" : "Online"}
        </Text>
      </div>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          if (renaming && draft.trim()) onRename(draft.trim());
          setRenaming(!renaming);
        }}
      >
        <CloudIcon name={renaming ? "check" : "pencil"} />
        {renaming ? "Save" : "Rename"}
      </Button>
      <Button size="sm" variant="destructive-ghost" onClick={onRemove}>
        <CloudIcon name="trash-2" />
        Remove
      </Button>
    </div>
  );
};

interface CloudSettingsProps {
  earlyAccess?: boolean;
  initialLocal?: boolean;
  confirmInitiallyOpen?: boolean;
}

const CloudSettings = (props: CloudSettingsProps) => {
  const { earlyAccess = true, initialLocal = false, confirmInitiallyOpen = false } = props;
  const [local, setLocal] = useState(initialLocal);
  const [signedIn, setSignedIn] = useState(true);
  const [confirming, setConfirming] = useState(confirmInitiallyOpen);
  const [devices, setDevices] = useState([
    { id: "mac", name: "This Mac" },
    { id: "linux", name: "Office Linux" },
  ]);
  return (
    <SettingsPage title="Cloud" icon={<CloudIcon name="cloud" />} contentLayout="fill">
      <ScrollArea flex="1" minH="0">
        <Stack gap="md" px="lg" pb="lg" maxW="3xl" w="full" mx="auto">
          <SimpleCard>
            <SimpleCardBody>
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
                <SectionTitle icon="user-round">Account</SectionTitle>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--pstdio-space-md, 0.5rem)",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
                    <p>{signedIn ? "Alex Morgan" : "Not signed in"}</p>
                    {signedIn && (
                      <Text textStyle="paragraph/S/regular" color="fg.muted">
                        alex@example.test
                      </Text>
                    )}
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setSignedIn(!signedIn)}>
                    <CloudIcon name={signedIn ? "log-out" : "user-round-key"} />
                    {signedIn ? "Sign out" : "Sign in"}
                  </Button>
                </div>
              </div>
            </SimpleCardBody>
          </SimpleCard>
          <SimpleCard>
            <SimpleCardBody>
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
                <SectionTitle icon="shield-check">Cloud access</SectionTitle>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--pstdio-space-md)",
                    color: "var(--ui-muted-foreground)",
                  }}
                >
                  <CloudIcon name={earlyAccess ? "circle-check" : "cloud"} />
                  <p>{earlyAccess ? "Early access enabled" : "Coming soon"}</p>
                </div>
              </div>
            </SimpleCardBody>
          </SimpleCard>
          {earlyAccess && signedIn && (
            <>
              <SimpleCard>
                <SimpleCardBody>
                  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
                    <SectionTitle icon="monitor">Your devices</SectionTitle>
                    {devices.map((device) => (
                      <DeviceRow
                        key={device.id}
                        name={device.name}
                        current={device.id === "mac"}
                        onRename={(name) =>
                          setDevices((current) =>
                            current.map((entry) => (entry.id === device.id ? { ...entry, name } : entry)),
                          )
                        }
                        onRemove={() => setDevices((current) => current.filter((entry) => entry.id !== device.id))}
                      />
                    ))}
                  </div>
                </SimpleCardBody>
              </SimpleCard>
              <SimpleCard>
                <SimpleCardBody>
                  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "var(--pstdio-space-md, 0.5rem)",
                        justifyContent: "space-between",
                      }}
                    >
                      <SectionTitle icon="folder">This project</SectionTitle>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "var(--pstdio-space-md)",
                          color: local ? "var(--ui-muted-foreground)" : "var(--pstdio-fg-success)",
                        }}
                      >
                        <CloudIcon name={local ? "cloud-off" : "circle-check"} />
                        <p>{local ? "Local" : "Synced"}</p>
                      </div>
                    </div>
                    {local && (
                      <>
                        <Text textStyle="paragraph/S/regular" color="fg.muted">
                          Syncing again merges the copies. Where both copies changed the same thing, one change is kept.
                        </Text>
                        <Button size="sm" variant="primary" alignSelf="flex-start" onClick={() => setLocal(false)}>
                          <CloudIcon name="cloud-upload" />
                          Sync with Cloud
                        </Button>
                      </>
                    )}
                  </div>
                </SimpleCardBody>
              </SimpleCard>
              {!local && (
                <AlertMessage
                  status="warning"
                  title="Make this project local"
                  endElement={
                    <Button size="2xs" variant="ghost" onClick={() => setConfirming(true)}>
                      <CloudIcon name="cloud-off" />
                      Make local
                    </Button>
                  }
                >
                  Syncing stops on all devices. Each device keeps its copy.
                </AlertMessage>
              )}
            </>
          )}
        </Stack>
      </ScrollArea>
      <DeleteConfirmationModal
        open={confirming}
        onClose={() => setConfirming(false)}
        headline="Make this project local?"
        buttonText="Make local"
        notificationText="Syncing stops on all devices. Each device keeps its copy. Syncing again merges the copies; where both copies changed the same thing, one change is kept."
        onDelete={() => {
          setLocal(true);
        }}
      />
    </SettingsPage>
  );
};

export const CloudSettingsConnected = () => <CloudSettings />;
export const CloudSettingsLocal = () => <CloudSettings initialLocal />;
export const CloudSettingsComingSoon = () => <CloudSettings earlyAccess={false} />;
export const CloudMakeLocalConfirmation = () => <CloudSettings confirmInitiallyOpen />;

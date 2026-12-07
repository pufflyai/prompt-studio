import { HStack, Popover, Portal, Spinner, Text, useSlotRecipe } from "@chakra-ui/react";
import { AlertMessage, DeleteConfirmationModal, PopoverHeader, psTheme, SimpleCard } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { Button } from "../../../components/themed-primitives";
import { CloudIcon, type CloudIconName } from "../../cloud-icon";

// PS-1116: three states for a device that returns after signing out or going offline.
export type ProposalState = "Signed out · 3 changed" | "Held for review" | "Synced · 2 replaced";

const warningStates = new Set(["Offline", "Held for review", "Synced · 2 replaced", "Sign in again"]);
const states = [
  "Synced",
  "Syncing 3",
  "Offline",
  "Local",
  "Signed out · 3 changed",
  "Held for review",
  "Synced · 2 replaced",
];

const statusColor = (state: string) => {
  if (state === "Synced") return "fg.success";
  return warningStates.has(state) ? "fg.warning" : "fg.muted";
};

const statusIcon = (state: string): CloudIconName => {
  if (state === "Offline") return "wifi-off";
  if (state === "Local" || state.startsWith("Signed out")) return "cloud-off";
  if (state === "Held for review" || state === "Synced · 2 replaced") return "triangle-alert";
  if (state === "Synced") return "circle-check";
  return "cloud";
};

const Row = (props: { label: string; detail: string }) => (
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "flex-start",
      gap: "var(--pstdio-space-lg)",
    }}
  >
    <Text textStyle="paragraph/S/regular">{props.label}</Text>
    <Text textStyle="paragraph/S/regular" color="fg.muted" textAlign="end">
      {props.detail}
    </Text>
  </div>
);

const Section = (props: { title: string; children: ReactNode }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
    <Text textStyle="label/S/medium" color="fg.muted">
      {props.title}
    </Text>
    {props.children}
  </div>
);

const Devices = () => (
  <Section title="Devices">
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
  </Section>
);

const Account = (props: { signedIn: boolean }) => (
  <Section title="Account">
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
      <CloudIcon name="user-round" />
      <Text textStyle="paragraph/S/regular">{props.signedIn ? "Alex Morgan" : "Not signed in"}</Text>
    </div>
  </Section>
);

const SignedOutDetails = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
    <Text textStyle="paragraph/S/regular" color="fg.muted">
      Sync is off on this device. Your changes stay here. When you sign in again, only the fields you changed are sent,
      and anything another device changed meanwhile keeps that device's version.
    </Text>
    <Section title="Changed on this device">
      <Row label="PS-1 Fix login redirect" detail="Title" />
      <Row label="PS-2 Add CSV export" detail="Assignee, status" />
      <Row label="PS-3 Rewrite onboarding copy" detail="Deleted" />
    </Section>
    <Account signedIn={false} />
    <Button size="sm" alignSelf="flex-start">
      <CloudIcon name="log-in" />
      Sign in
    </Button>
  </div>
);

const HeldDetails = () => {
  const [confirm, setConfirm] = useState<"apply" | "discard">();
  const [resolved, setResolved] = useState<string>();
  if (resolved)
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
        <AlertMessage status="success" title={resolved} />
        <Devices />
      </div>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
      <AlertMessage
        status="warning"
        title="Changes held for review"
        endElement={
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
            <Button size="xs" variant="outline" onClick={() => setConfirm("discard")}>
              Discard
            </Button>
            <Button size="xs" onClick={() => setConfirm("apply")}>
              Apply
            </Button>
          </div>
        }
      >
        This Mac came back with more changes than Cloud applies on its own. Nothing was uploaded, and your other devices
        keep syncing.
      </AlertMessage>
      <Section title="Held on this device">
        <Row label="3 tickets deleted" detail="PS-1, PS-2, PS-3" />
        <Row label="1 ticket changed" detail="PS-4 title" />
      </Section>
      <Account signedIn />
      <DeleteConfirmationModal
        open={confirm === "apply"}
        onClose={() => setConfirm(undefined)}
        headline="Apply the held changes?"
        buttonText="Apply changes"
        notificationText="3 tickets will be deleted on every device. Tickets another device changed while this Mac was away keep that device's version."
        onDelete={() => setResolved("Held changes applied")}
      />
      <DeleteConfirmationModal
        open={confirm === "discard"}
        onClose={() => setConfirm(undefined)}
        headline="Discard the held changes?"
        buttonText="Discard changes"
        notificationText="This Mac takes Cloud's copy of the project and starts syncing again. The held changes are removed from this Mac."
        onDelete={() => setResolved("Held changes discarded. This Mac matches Cloud.")}
      />
    </div>
  );
};

const ReplacedDetails = () => {
  const [dismissed, setDismissed] = useState(false);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
      {!dismissed && (
        <Section title="Replaced while this Mac was away">
          <Row label="PS-2 assignee" detail="Kept Dev from Office Linux (yours: Cara)" />
          <Row label="PS-5 rename" detail="Not applied: deleted on Office Linux" />
          <Button size="xs" variant="ghost" alignSelf="flex-start" onClick={() => setDismissed(true)}>
            <CloudIcon name="check" />
            Dismiss
          </Button>
        </Section>
      )}
      <Devices />
      <Account signedIn />
    </div>
  );
};

const SyncedDetails = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
    <Devices />
    <Account signedIn />
  </div>
);

const details = (state: string) => {
  if (state.startsWith("Signed out")) return <SignedOutDetails />;
  if (state === "Held for review") return <HeldDetails />;
  if (state === "Synced · 2 replaced") return <ReplacedDetails />;
  return <SyncedDetails />;
};

const CloudStatus = (props: { state: string; open?: boolean }) => {
  const { state, open = false } = props;
  const styles = useSlotRecipe({ recipe: psTheme.getSlotRecipe("popover") })({ variant: "widget" });
  return (
    <Popover.Root positioning={{ placement: "top-end" }} defaultOpen={open} key={`${state}-${open}`}>
      <Popover.Trigger asChild>
        <Button size="xs" variant="ghost-static" color={statusColor(state)}>
          {state === "Syncing 3" ? <Spinner size="xs" /> : <CloudIcon name={statusIcon(state)} />}
          {state}
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content css={styles.content} maxW="360px">
            <PopoverHeader
              icon={<CloudIcon name="cloud" />}
              title={<Popover.Title>Prompt Studio Cloud</Popover.Title>}
            />
            <Popover.Body px="md" pb="sm">
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
                <HStack gap="xs" color={statusColor(state)}>
                  <CloudIcon name={statusIcon(state)} />
                  <Text textStyle="paragraph/S/regular">{state}</Text>
                </HStack>
                {details(state)}
              </div>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};

export const StatusStates = () => (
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
            {states.indexOf(state) > 3 ? "New" : "Existing"}
          </Text>
          <CloudStatus state={state} />
        </div>
      </SimpleCard>
    ))}
  </div>
);

export const ReturnPopover = (props: { state: ProposalState }) => (
  <div
    style={{
      padding: "var(--pstdio-space-xl)",
      height: "100%",
      minHeight: "520px",
      display: "flex",
      alignItems: "flex-end",
      justifyContent: "flex-end",
    }}
  >
    <CloudStatus state={props.state} open />
  </div>
);

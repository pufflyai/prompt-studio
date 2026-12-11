import { HStack, Stack, Tabs, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  type DeviceLogin,
  type TeamInvitationView,
  type TeamMember,
} from "@pstdio/sdk/extensions";
import { DeleteConfirmationModal, SettingsPage } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { Button } from "./button";
import { CloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";
import { InviteMember } from "./invite-member";
import { ManagedExtensionRows } from "./managed-extensions";
import type { cloudCommands } from "./project-state";
import { TeamEnrollment } from "./team-enrollment";
import { TeamNavigation, type TeamTab } from "./team-navigation";
import { TeamPeople } from "./team-people";
import { TeamPicker } from "./team-picker";
import { TeamProjectRows } from "./team-projects";

export default {
  title: "Cloud/Team settings",
  description: "Shared parameter editor rows for team, people and policy, with synthetic data; no account calls.",
};

const inviteCode = "c".repeat(43);
const recipient = { userId: "riley", name: "Riley Chen", handle: "rileychen", role: "member" } as const;
const recipientLogin: DeviceLogin = {
  accountId: recipient.userId,
  deviceId: "canvas-device",
  managerOrigin: "https://accounts.example.test",
  relayOrigin: "https://relay.example.test",
  email: "riley@example.test",
};

const accountCall = async (method: string, params?: { request?: { op?: string; code?: string } }) => {
  const request = params?.request;
  if (method === "account.read" && request?.op === "inspectInviteCode") {
    const view: TeamInvitationView =
      request.code === inviteCode
        ? { state: "pending", teamName: "Studio Team", signedInEmail: recipientLogin.email }
        : { state: "unknown" };
    return view;
  }
  if (method === "account.manage" && request?.op === "acceptInviteCode" && request.code === inviteCode) {
    return { state: "joined", accountId: "studio-team" };
  }
  throw new Error("This action is unavailable in Canvas");
};

const client = createWebviewClient<typeof cloudCommands>({
  extensionId: "pstdio.cloud",
  call: accountCall as Parameters<typeof createWebviewClient>[0]["call"],
  onEvent: () => () => {},
});
const people: (TeamMember & { handle: string })[] = [
  { userId: "alex", name: "Alex Morgan", handle: "alexmorgan", role: "owner" },
  { userId: "morgan", name: "Morgan Lee", handle: "morganlee", role: "member" },
  { userId: "lana", name: "Lana Steiner", handle: "lanasteiner", role: "member" },
  { userId: "sofia", name: "Sofia Davis", handle: "sofiadavis", role: "member" },
  { userId: "drew", name: "Drew Cano", handle: "drewcano", role: "member" },
  { userId: "marcus", name: "Marcus Lane", handle: "marcuslane", role: "member" },
];
const Context = (props: { children: ReactNode }) => {
  const { children } = props;
  return (
    <CloudContext
      value={{
        client,
        t: (key, fallback = key, values) =>
          fallback.replace(/\{\{(\w+)\}\}/g, (_match, name) => String(values?.[name] ?? name)),
      }}
    >
      {children}
    </CloudContext>
  );
};

const TeamFrame = (props: { owner: boolean; joined?: boolean }) => {
  const { owner, joined } = props;
  const [members, setMembers] = useState(joined ? [...people, recipient] : people);
  const memberId = owner ? "alex" : "morgan";
  const userId = joined ? recipient.userId : memberId;
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<TeamMember>();
  return (
    <Context>
      <Stack h="2xl" maxH="full" minH="0">
        <SettingsPage
          title="Members"
          icon={<CloudIcon name="users" />}
          description={<Text color="fg.muted">Studio Team</Text>}
          headerActions={
            owner && (
              <Button size="sm" variant="primary" onClick={() => setInviting(true)}>
                <CloudIcon name="plus" />
                Invite member
              </Button>
            )
          }
        >
          <TeamPeople members={members} userId={userId} owner={owner} remove={setRemoving} />
          <HStack>
            <Button size="sm" variant="ghost">
              Team actions
              <CloudIcon name="chevron-down" />
            </Button>
          </HStack>
        </SettingsPage>
        {inviting && (
          <InviteMember
            invitation={{
              id: "synthetic-invite",
              code: inviteCode,
              expiresAt: "2026-12-01T18:00:00Z",
            }}
            busy={false}
            clearError={() => {}}
            retry={() => {}}
            revoke={() => setInviting(false)}
            close={() => setInviting(false)}
          />
        )}
        {removing && (
          <DeleteConfirmationModal
            open
            onClose={() => setRemoving(undefined)}
            headline={`Remove ${removing.name}?`}
            notificationText="Access to the team and its projects will be removed. Downloaded copies remain."
            buttonText="Remove member"
            onDelete={() => {
              setMembers(members.filter(({ userId }) => userId !== removing.userId));
              setRemoving(undefined);
            }}
          />
        )}
      </Stack>
    </Context>
  );
};
export const OwnerTeam = () => <TeamFrame owner />;
export const MemberTeam = () => <TeamFrame owner={false} />;

const InviteRecipientFrame = () => {
  const [open, setOpen] = useState(false);
  const [joined, setJoined] = useState(false);
  if (joined) return <TeamFrame owner={false} joined />;
  return (
    <Context>
      <SettingsPage title="Members" icon={<CloudIcon name="users" />}>
        <Text color="fg.muted">Create a team or join with an invite code.</Text>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Join team
        </Button>
      </SettingsPage>
      {open && (
        <TeamEnrollment
          mode="join"
          login={recipientLogin}
          close={() => setOpen(false)}
          created={() => {}}
          joined={() => setJoined(true)}
        />
      )}
    </Context>
  );
};
export const InviteRecipient = {
  description: "Copy the example code in Owner Team, then inspect and accept it as Riley.",
  render: InviteRecipientFrame,
};

const extensions = [
  { extensionId: "onefin.pulse", name: "Onefin Pulse", publisher: "Onefin", version: "1.2.0", icon: "activity" },
  {
    extensionId: "pstdio.planner",
    name: "Planner",
    publisher: "Prompt Studio",
    version: "0.48.0",
    icon: "list-checks",
  },
  { extensionId: "pstdio.notes", name: "Notes", publisher: "Prompt Studio", version: "0.48.0", icon: "notebook-pen" },
  { extensionId: "pstdio.files", name: "Files", publisher: "Prompt Studio", version: "0.48.0", icon: "folder" },
];

const ManagedFrame = (props: { owner: boolean }) => {
  const { owner } = props;
  const [required, setRequired] = useState(["onefin.pulse"]);
  return (
    <Context>
      <Stack h="2xl" maxH="full" minH="0">
        <SettingsPage
          title="Managed extensions"
          icon={<CloudIcon name="package-check" />}
          description={
            <Stack gap="sm">
              <Text color="fg.muted">Studio Team</Text>
              <Text color="fg.muted">
                Selected extensions are installed automatically in team projects. Only the team owner can change them.
              </Text>
            </Stack>
          }
        >
          <ManagedExtensionRows
            owner={owner}
            ready
            rows={extensions.map((row) => ({
              ...row,
              source: { ...row, instanceId: row.extensionId },
              decision: {
                extensionId: row.extensionId,
                selectionId: "synthetic-selection",
                required: required.includes(row.extensionId)
                  ? { ...row, revision: "a".repeat(64), selectionId: "synthetic-selection" }
                  : null,
              },
            }))}
            change={(row, managed) =>
              setRequired(managed ? [...required, row.extensionId] : required.filter((id) => id !== row.extensionId))
            }
          />
        </SettingsPage>
      </Stack>
    </Context>
  );
};
export const OwnerManagedExtensions = () => <ManagedFrame owner />;
export const MemberManagedExtensions = () => <ManagedFrame owner={false} />;

export const Teams = () => {
  const [tab, setTab] = useState<TeamTab>("members");
  const [selectedProject, selectProject] = useState<string>();
  const team = { accountId: "studio-team", name: "Studio Team", role: "owner", features: { relay: true } } as const;
  return (
    <Context>
      <Tabs.Root
        value={tab}
        onValueChange={({ value }) => setTab(value as TeamTab)}
        size="sm"
        h="2xl"
        maxH="full"
        minH="0"
        display="flex"
        flexDirection="column"
      >
        <Stack px="lg" pt="lg" maxW="3xl" w="full" mx="auto" flexShrink="0">
          <TeamNavigation selection={<TeamPicker teams={[team]} selected={team.accountId} onSelect={() => {}} />} />
        </Stack>
        <Tabs.Content value={tab} flex="1" minH="0" p="0">
          {tab === "members" && <TeamFrame owner />}
          {tab === "managed" && <ManagedFrame owner />}
          {tab === "projects" && (
            <SettingsPage title="Projects" icon={<CloudIcon name="folder" />}>
              <TeamProjectRows
                projects={[
                  { workbenchId: "launch", name: "Product launch", userIds: ["alex", "morgan"] },
                  { workbenchId: "research", name: "Research", userIds: ["alex"] },
                ]}
                selected={selectedProject}
                select={selectProject}
              />
              {selectedProject && (
                <Text>Project access: Alex Morgan{selectedProject === "launch" ? ", Morgan Lee" : ""}</Text>
              )}
            </SettingsPage>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </Context>
  );
};

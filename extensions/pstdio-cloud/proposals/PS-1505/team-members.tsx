import { Box, HStack, Input, Stack, Table, Text } from "@chakra-ui/react";
import { EmptyState, SearchableMenu } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import { UserEditor } from "../../src/user-editor";
import type { Person } from "./fixtures";
import { ProposalDialog } from "./proposal-dialog";

interface TeamPeopleProps {
  people: Person[];
  owner: boolean;
  userId: string;
  query: string;
  remove: (id: string) => void;
}
export const TeamPeople = ({ people, owner, userId, query, remove }: TeamPeopleProps) => {
  const [action, setAction] = useState<{ person: Person; kind: string }>();
  const [offer, setOffer] = useState<string>();
  const filtered = people.filter((p) => `${p.name} ${p.handle}`.toLowerCase().includes(query.toLowerCase()));
  const current = userId;
  return (
    <Stack gap="md">
      {offer && (
        <HStack bg="bg.muted" p="md" justify="space-between" borderRadius="xs">
          <Text textStyle="label/M/regular">Ownership offered to {offer}. Waiting for acceptance.</Text>
          <Button size="xs" variant="ghost" onClick={() => setOffer(undefined)}>
            Cancel offer
          </Button>
        </HStack>
      )}
      <Table.Root size="sm" variant="line">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeader>Member</Table.ColumnHeader>
            <Table.ColumnHeader w="1/4">Role</Table.ColumnHeader>
            <Table.ColumnHeader w="12">
              <Box srOnly>Actions</Box>
            </Table.ColumnHeader>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {filtered.map((person) => (
            <Table.Row key={person.userId}>
              <Table.Cell py="md">
                <UserEditor name={person.name} handle={person.handle} current={person.userId === current} />
              </Table.Cell>
              <Table.Cell>
                <Text textStyle="label/M/regular" color="fg.muted">
                  {person.role === "owner" ? "Owner" : "Member"}
                </Text>
              </Table.Cell>
              <Table.Cell>
                {owner && person.role !== "owner" && (
                  <SearchableMenu
                    trigger={
                      <Button size="xs" variant="ghost" aria-label={`Actions for ${person.name}`}>
                        <CloudIcon name="ellipsis" />
                      </Button>
                    }
                    searchPlaceholder="Find action"
                    emptyState="No actions"
                    showSearch={false}
                    items={[
                      {
                        id: "transfer",
                        label: "Transfer ownership…",
                        onSelect: () => setAction({ person, kind: "transfer" }),
                      },
                      {
                        id: "remove",
                        label: "Remove from team…",
                        onSelect: () => setAction({ person, kind: "remove" }),
                      },
                    ]}
                  />
                )}
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
      {!filtered.length && <EmptyState title="No members found" description="Try another name or handle." />}
      {action && (
        <ProposalDialog
          title={`${action.kind === "remove" ? "Remove" : "Transfer ownership to"} ${action.person.name}?`}
          close={() => setAction(undefined)}
          action={action.kind === "remove" ? "Remove member" : "Offer ownership"}
          submit={() => {
            if (action.kind === "remove") remove(action.person.userId);
            else setOffer(action.person.name);
            setAction(undefined);
          }}
        >
          <Text color="fg.muted">
            {action.kind === "remove"
              ? "They will lose access to this team and its projects. Downloaded copies remain."
              : "They must accept before ownership changes. You remain the owner until then."}
          </Text>
        </ProposalDialog>
      )}
    </Stack>
  );
};

export const InviteMember = ({ close, teamName }: { close: () => void; teamName: string }) => {
  const [copied, setCopied] = useState(false);
  const [revoked, setRevoked] = useState(false);
  return (
    <ProposalDialog title={`Invite to ${teamName}`} close={close}>
      <Stack gap="lg">
        <Text color="fg.muted">
          Share this code with someone you want to join the team. You can give them project access after they join.
        </Text>
        <Stack gap="sm">
          <Text textStyle="label/M/medium">Invite code</Text>
          <HStack>
            <Input aria-label="Invite code" readOnly value={revoked ? "Invite revoked" : "studio-team-demo-invite"} />
            <Button size="sm" variant="outline" disabled={revoked} onClick={() => setCopied(true)}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </HStack>
          <Text color="fg.muted" textStyle="label/S/regular">
            {revoked ? "This invite can no longer be used." : "Expires in 7 days · Synthetic preview code"}
          </Text>
        </Stack>
        <Box>
          <Button size="sm" variant="destructive-ghost" disabled={revoked} onClick={() => setRevoked(true)}>
            Revoke invite
          </Button>
        </Box>
      </Stack>
    </ProposalDialog>
  );
};

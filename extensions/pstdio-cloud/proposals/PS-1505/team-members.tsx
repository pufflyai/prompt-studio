import { Box, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { type ReactNode, useState } from "react";
import { Button } from "../../src/button";
import type { Person } from "./fixtures";
import { ProposalDialog } from "./proposal-dialog";
import { MemberCell, TeamTable } from "./team-table";

interface TeamPeopleProps {
  people: Person[];
  owner: boolean;
  userId: string;
  actions?: ReactNode;
  remove: (id: string) => void;
}
export const TeamPeople = ({ people, owner, userId, actions, remove }: TeamPeopleProps) => {
  const [action, setAction] = useState<{ person: Person; kind: string }>();
  const [offer, setOffer] = useState<string>();
  const current = userId;
  return (
    <Stack gap="0" h="full" minH="0">
      {offer && (
        <HStack bg="bg.muted" p="md" justify="space-between" borderRadius="xs">
          <Text textStyle="label/M/regular">Ownership offered to {offer}. Waiting for acceptance.</Text>
          <Button size="xs" variant="ghost" onClick={() => setOffer(undefined)}>
            Cancel offer
          </Button>
        </HStack>
      )}
      <TeamTable
        title="Members"
        hiddenColumns={["id"]}
        toolbarActions={actions}
        getRowId={(row) => String(row.id)}
        data={people.map((person) => ({
          id: person.userId,
          Member: {
            display: (
              <MemberCell person={person} current={person.userId === current}>
                {person.name}
              </MemberCell>
            ),
            sortValue: person.name,
          },
          Handle: `@${person.handle}`,
          Role: person.role === "owner" ? "Owner" : "Member",
        }))}
        columnTypes={{ Member: "string", Handle: "string", Role: "string" }}
        groupableColumns={["Role"]}
        getRowActions={(row) => {
          const person = people.find((person) => person.userId === row.id);
          if (!owner || !person || person.role === "owner") return [];
          return [
            { label: "Transfer ownership…", onSelect: () => setAction({ person, kind: "transfer" }) },
            { label: "Remove from team…", destructive: true, onSelect: () => setAction({ person, kind: "remove" }) },
          ];
        }}
      />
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

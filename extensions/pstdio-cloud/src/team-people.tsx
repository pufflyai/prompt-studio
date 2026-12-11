import type { TeamMember } from "@pstdio/sdk/extensions";
import { useCloudContext } from "./cloud-context";
import { MemberCell, TeamTable } from "./team-table";

interface TeamPeopleProps {
  members: (TeamMember & { handle?: string })[];
  userId: string;
  owner: boolean;
  busy?: boolean;
  remove: (member: TeamMember) => void;
  transfer?: (member: TeamMember) => void;
}
export const TeamPeople = ({ members, userId, owner, busy, remove, transfer }: TeamPeopleProps) => {
  const { t } = useCloudContext();
  const memberColumn = t("teams.member", "Member");
  const roleColumn = t("members.role", "Role");
  return (
    <TeamTable
      id="members"
      hiddenColumns={["id"]}
      getRowId={(row) => String(row.id)}
      data={members.map((person) => ({
        id: person.userId,
        [memberColumn]: {
          display: (
            <MemberCell person={person} current={person.userId === userId}>
              {person.name}
            </MemberCell>
          ),
          sortValue: person.name,
        },
        [roleColumn]: person.role === "owner" ? t("teams.owner", "Owner") : t("teams.member", "Member"),
      }))}
      getRowActions={(row) => {
        const person = members.find((person) => person.userId === row.id);
        if (!owner || busy || !person || person.role === "owner") return [];
        return [
          ...(transfer
            ? [{ label: t("ownership.transferAction", "Transfer ownership…"), onSelect: () => transfer(person) }]
            : []),
          { label: t("members.removeAction", "Remove from team…"), destructive: true, onSelect: () => remove(person) },
        ];
      }}
    />
  );
};

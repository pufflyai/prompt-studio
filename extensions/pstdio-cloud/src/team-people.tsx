import type { TeamMember } from "@pstdio/sdk/extensions";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";
import { UserEditor } from "./user-editor";

interface TeamPeopleProps {
  members: (TeamMember & { handle?: string })[];
  userId: string;
  owner: boolean;
  busy?: boolean;
  remove: (member: TeamMember) => void;
}

export const TeamPeople = ({ members, userId, owner, busy, remove }: TeamPeopleProps) => {
  const { t } = useCloudContext();
  return (
    <ParamEditor
      params={members.map((member) => ({
        id: member.userId,
        type: "property" as const,
        name: member.role === "owner" ? t("teams.owner", "Owner") : t("teams.member", "Member"),
        value: (
          <UserEditor name={member.name} handle={member.handle} current={userId === member.userId}>
            {owner && member.role !== "owner" && (
              <Button
                size="sm"
                variant="destructive-ghost"
                disabled={busy}
                aria-label={t("members.removeNamed", "Remove {{name}}", { name: member.name })}
                onClick={() => remove(member)}
              >
                <CloudIcon name="trash-2" />
              </Button>
            )}
          </UserEditor>
        ),
      }))}
    />
  );
};

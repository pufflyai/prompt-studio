import { ProposalContext } from "./fixtures";
import { TeamSettings, type TeamSettingsProps } from "./team-settings";

export default {
  title: "Proposals/PS-1505 Team management",
  description:
    "Linear-inspired people-first lists, aligned roles and contextual actions. Explore all three tabs, invites, project access and extension requirements. Synthetic local data only. Reference: https://linear.app/changelog/2022-07-14-guest-accounts",
};

export const TeamManagement = {
  description:
    "Use the frame controls for owner/member, no-team, loading and error states. Use the interface for tabs, search and dialogs. No host requests or real records.",
  args: { role: "owner", state: "ready" },
  controls: {
    role: {
      type: "select",
      options: [
        { value: "owner", label: "Owner" },
        { value: "member", label: "Member" },
      ],
    },
    state: {
      type: "select",
      options: ["ready", "no-team", "loading", "error"].map((value) => ({ value, label: value })),
    },
  },
  render: (args: TeamSettingsProps) => (
    <ProposalContext>
      <TeamSettings key={`${args.role}-${args.state}`} {...args} />
    </ProposalContext>
  ),
};

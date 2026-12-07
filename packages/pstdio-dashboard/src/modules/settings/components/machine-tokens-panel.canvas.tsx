import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MachineTokensPanelView } from "./machine-tokens-panel";

const meta: CanvasMeta<typeof MachineTokensPanelView> = {
  title: "UI V1/Product/Settings/Machine tokens",
  component: MachineTokensPanelView,
};
export default meta;
type Story = CanvasFrame<typeof MachineTokensPanelView>;
export const ActiveToken: Story = {
  id: "projectsettings-machinetokenspanel--active-token",
  args: {
    tokens: [
      {
        id: "token-1",
        principalId: "principal-1",
        name: "Notion launcher",
        tokenPrefix: "pst_at_018f",
        projectId: "project-1",
        commandScopes: ["pstdio.planner.command.start-attempt"],
        expiresAt: "2026-09-25T08:00:00.000Z",
        lastUsedAt: "2026-08-26T08:00:00.000Z",
        revokedAt: null,
        createdAt: "2026-08-26T07:00:00.000Z",
      },
    ],
    issuedToken: "pst_at_018f_shown-once",
    name: "",
    scopes: "",
    expiresInDays: "30",
    onNameChange: () => {},
    onScopesChange: () => {},
    onExpiresInDaysChange: () => {},
    onIssue: () => {},
    onRevoke: () => {},
    onCopy: () => {},
  },
};

export const IssueOutcomeUnconfirmed: Story = {
  id: "projectsettings-machinetokenspanel--issue-outcome-unconfirmed",
  args: {
    ...ActiveToken.args!,
    issuedToken: null,
    name: "Agent",
    scopes: "pstdio.planner.command.start-attempt",
    unresolvedIssue: true,
  },
};

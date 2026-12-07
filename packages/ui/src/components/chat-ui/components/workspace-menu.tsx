import { Button } from "@ui-sdk/react/button";
import { ArrowUpRight, ChevronDown, GitBranch } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import { SearchableMenu, type SearchableMenuItem } from "@/components/overlays/searchable-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import "./composer-workspace-controls.css";
export interface ChatWorkspaceOption {
  id: string;
  title: string;
  shorthand?: string;
  branch?: string | null;
  disabled?: boolean;
}

interface ChatWorkspaceMenuProps {
  workspaces: ChatWorkspaceOption[];
  selectedWorkspaceId: string;
  selectedWorkspaceLabel: string;
  onSelectWorkspace: (workspaceId: string) => void;
  onOpenWorkspace?: () => void;
  isDisabled?: boolean;
}

const buildWorkspaceItems = (
  workspaces: ChatWorkspaceOption[],
  selectedWorkspaceId: string,
  onSelectWorkspace: (workspaceId: string) => void,
) =>
  workspaces.map(
    (workspace): SearchableMenuItem => ({
      id: workspace.id,
      label: workspace.title,
      searchText: [workspace.title, workspace.shorthand, workspace.branch].filter(Boolean).join(" "),
      icon: GitBranch,
      isSelected: workspace.id === selectedWorkspaceId,
      isDisabled: workspace.disabled,
      onSelect: () => {
        if (!workspace.disabled) onSelectWorkspace(workspace.id);
      },
    }),
  );

interface WorkspaceMenuButtonProps {
  label: string;
  disabled?: boolean;
  opensWorkspace?: boolean;
  onClick?: () => void;
}

const renderWorkspaceMenuButton = (props: WorkspaceMenuButtonProps) => {
  const { label, disabled = false, opensWorkspace = false, onClick } = props;

  return (
    <Button
      data-variant="ghost"
      data-size="xs"
      className="pstdio-composer-workspace-trigger"
      aria-label={opensWorkspace ? "Open workspace" : "Select workspace"}
      disabled={disabled}
      focusableWhenDisabled
      onClick={onClick}
    >
      <GitBranch size={14} aria-hidden />
      <span className="pstdio-composer-workspace-label">{label}</span>
      {opensWorkspace ? <ArrowUpRight size={14} aria-hidden /> : null}
      {!opensWorkspace && !disabled ? <ChevronDown size={14} aria-hidden /> : null}
    </Button>
  );
};

export const ChatWorkspaceMenu = (props: ChatWorkspaceMenuProps) => {
  const {
    workspaces,
    selectedWorkspaceId,
    selectedWorkspaceLabel,
    onSelectWorkspace,
    onOpenWorkspace,
    isDisabled = false,
  } = props;
  const selectedLabel = selectedWorkspaceLabel || "Select workspace";

  if (isDisabled) {
    return (
      <Tooltip content="Open workspace" disabled={!onOpenWorkspace}>
        {renderWorkspaceMenuButton({
          label: selectedLabel,
          opensWorkspace: Boolean(onOpenWorkspace),
          disabled: !onOpenWorkspace,
          onClick: onOpenWorkspace,
        })}
      </Tooltip>
    );
  }

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
      <SearchableMenu
        trigger={
          <Tooltip content={workspaces.length === 0 ? "No workspaces" : "Select workspace"}>
            {renderWorkspaceMenuButton({ label: selectedLabel, disabled: workspaces.length === 0 })}
          </Tooltip>
        }
        items={buildWorkspaceItems(workspaces, selectedWorkspaceId, onSelectWorkspace)}
        width="280px"
        showSearch={workspaces.length > 10}
        searchPlaceholder="Search workspaces..."
        contentTestId="session-workspace-options"
        emptyState={
          <ListRow
            asChild
            variant="compact"
            id="empty"
            label="No workspaces"
            icon={<GitBranch size={16} aria-hidden />}
            disabled
          />
        }
      />
      {onOpenWorkspace ? (
        <Tooltip content="Open workspace">
          <Button
            data-size="xs"
            data-variant="ghost"
            data-icon-button=""
            aria-label="Open workspace"
            onClick={onOpenWorkspace}
          >
            <ArrowUpRight size={14} />
          </Button>
        </Tooltip>
      ) : null}
    </div>
  );
};

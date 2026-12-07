import { Button, Icon, IconButton, Text } from "@chakra-ui/react";
import { ArrowUpRight, ChevronDown, GitBranch } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import { SearchableMenu, type SearchableMenuItem } from "@/components/overlays/searchable-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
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

  const button = (
    <Button
      variant="ghost"
      size="xs"
      px="2xs"
      minW="0"
      aria-label={opensWorkspace ? "Open workspace" : "Select workspace"}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon as={GitBranch} boxSize="14px" color="fg" />
      <Text textStyle="label/XS/medium" color="fg" ml="2xs" truncate>
        {label}
      </Text>
      {opensWorkspace ? <Icon as={ArrowUpRight} boxSize="14px" color="fg.muted" /> : null}
      {!opensWorkspace && !disabled ? <Icon as={ChevronDown} boxSize="14px" color="fg.muted" /> : null}
    </Button>
  );
  return disabled ? <div style={{ minWidth: 0 }}>{button}</div> : button;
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
          <Menu.Item value="empty" asChild>
            <ListRow
              asChild
              variant="compact"
              id="empty"
              label="No workspaces"
              icon={<Icon as={GitBranch} boxSize="16px" />}
              disabled
            />
          </Menu.Item>
        }
      />
      {onOpenWorkspace ? (
        <Tooltip content="Open workspace">
          <IconButton size="xs" variant="ghost" aria-label="Open workspace" onClick={onOpenWorkspace}>
            <ArrowUpRight size={14} />
          </IconButton>
        </Tooltip>
      ) : null}
    </div>
  );
};

import { Box, Button, HStack, Icon, IconButton, Text } from "@chakra-ui/react";
import { ArrowUpRight, ChevronDown, GitBranch, Monitor } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import { SearchableMenu, type SearchableMenuItem } from "@/components/overlays/searchable-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import type { ChatDeviceOption } from "./device-menu";

export interface ChatWorkspaceOption {
  id: string;
  title: string;
  shorthand?: string;
  branch?: string | null;
  disabled?: boolean;
}

/** The machine a session runs on. Choosing one lists that machine's workspaces. */
export interface ChatWorkspaceDevice {
  devices: ChatDeviceOption[];
  selectedDeviceId: string;
  onSelectDevice?: (deviceId: string) => void;
  /** An existing session stays on the device that runs it. */
  isDisabled?: boolean;
}

interface ChatWorkspaceMenuProps {
  device?: ChatWorkspaceDevice;
  workspaces: ChatWorkspaceOption[];
  selectedWorkspaceId: string;
  selectedWorkspaceLabel: string;
  onSelectWorkspace: (workspaceId: string) => void;
  onOpenWorkspace?: () => void;
  isDisabled?: boolean;
}

const WORKSPACE_GROUP = "Workspace";

const buildWorkspaceItems = (props: ChatWorkspaceMenuProps, group?: string) => {
  const { workspaces, selectedWorkspaceId, onSelectWorkspace } = props;
  if (group && workspaces.length === 0)
    return [{ id: "workspace:none", label: "No workspaces", icon: GitBranch, group, isDisabled: true }];
  return workspaces.map(
    (workspace): SearchableMenuItem => ({
      id: workspace.id,
      label: workspace.title,
      searchText: [workspace.title, workspace.shorthand, workspace.branch].filter(Boolean).join(" "),
      icon: GitBranch,
      group,
      isSelected: workspace.id === selectedWorkspaceId,
      isDisabled: workspace.disabled,
      onSelect: () => {
        if (!workspace.disabled) onSelectWorkspace(workspace.id);
      },
    }),
  );
};

// One dropdown browses both: choosing a device keeps it open and lists that device's workspaces below.
const buildMenuItems = (props: ChatWorkspaceMenuProps): SearchableMenuItem[] => {
  const { device } = props;
  if (!device) return buildWorkspaceItems(props);
  const devices = device.devices.map(
    (option): SearchableMenuItem => ({
      // Device and workspace IDs share one menu, and the current device's ID is empty.
      id: `device:${option.id}`,
      label: option.current ? "This device" : option.name,
      searchText: option.name,
      icon: Monitor,
      group: "Device",
      closeOnSelect: false,
      isSelected: option.id === device.selectedDeviceId,
      isDisabled: device.isDisabled || option.disabled,
      onSelect: () => {
        if (option.id !== device.selectedDeviceId) device.onSelectDevice?.(option.id);
      },
    }),
  );
  return [...devices, ...buildWorkspaceItems(props, WORKSPACE_GROUP)];
};

const deviceLabel = (device: ChatWorkspaceDevice) => {
  const selected = device.devices.find((option) => option.id === device.selectedDeviceId);
  return selected?.current || !selected ? "This device" : selected.name;
};

// One device has nothing to choose, so the device is only named when it is not this one or can change.
const showsDevice = (device?: ChatWorkspaceDevice): device is ChatWorkspaceDevice =>
  Boolean(device && (device.devices.length > 1 || deviceLabel(device) !== "This device"));

interface WorkspaceMenuButtonProps {
  device?: string;
  label: string;
  disabled?: boolean;
  opensWorkspace?: boolean;
  onClick?: () => void;
}

const renderWorkspaceMenuButton = (props: WorkspaceMenuButtonProps) => {
  const { device, label, disabled = false, opensWorkspace = false, onClick } = props;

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
      {device ? (
        <>
          <Icon as={Monitor} boxSize="14px" color="fg" />
          <Text
            data-testid="session-device"
            textStyle="label/XS/medium"
            color="fg"
            ml="2xs"
            truncate
            flexShrink={0}
            maxW="40%"
          >
            {device}
          </Text>
          <Text textStyle="label/XS/regular" color="fg.subtle" mx="2xs" aria-hidden="true">
            /
          </Text>
        </>
      ) : null}
      <Icon as={GitBranch} boxSize="14px" color="fg" />
      <Text textStyle="label/XS/medium" color="fg" ml="2xs" truncate>
        {label}
      </Text>
      {opensWorkspace ? <Icon as={ArrowUpRight} boxSize="14px" color="fg.muted" /> : null}
      {!opensWorkspace && !disabled ? <Icon as={ChevronDown} boxSize="14px" color="fg.muted" /> : null}
    </Button>
  );
  return disabled ? <Box minW="0">{button}</Box> : button;
};

export const ChatWorkspaceMenu = (props: ChatWorkspaceMenuProps) => {
  const { device, selectedWorkspaceLabel, onOpenWorkspace, isDisabled = false } = props;
  const selectedLabel = selectedWorkspaceLabel || "Select workspace";
  const deviceName = showsDevice(device) ? deviceLabel(device) : undefined;
  const items = buildMenuItems(props);
  const hasChoices = items.some((item) => !item.isDisabled);
  const menuTitle = device ? "Select device and workspace" : "Select workspace";

  if (isDisabled) {
    return (
      <Tooltip content="Open workspace" disabled={!onOpenWorkspace}>
        {renderWorkspaceMenuButton({
          device: deviceName,
          label: selectedLabel,
          opensWorkspace: Boolean(onOpenWorkspace),
          disabled: !onOpenWorkspace,
          onClick: onOpenWorkspace,
        })}
      </Tooltip>
    );
  }

  return (
    <HStack gap="sm" minW="0">
      <SearchableMenu
        trigger={
          <Tooltip content={hasChoices ? menuTitle : "No workspaces"}>
            {renderWorkspaceMenuButton({ device: deviceName, label: selectedLabel, disabled: !hasChoices })}
          </Tooltip>
        }
        items={items}
        width="280px"
        showSearch={items.length > 10}
        searchPlaceholder={device ? "Search devices and workspaces..." : "Search workspaces..."}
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
    </HStack>
  );
};

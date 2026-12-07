import { Button } from "@ui-sdk/react/button";
import { ChevronDown, Monitor } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import { SearchableMenu, type SearchableMenuItem } from "@/components/overlays/searchable-menu";
import { Tooltip } from "@/components/primitives/tooltip";
import "./composer-workspace-controls.css";

export interface ChatDeviceOption {
  id: string;
  name: string;
  /** The device showing this view. */
  current?: boolean;
  disabled?: boolean;
}

interface ChatDeviceMenuProps {
  devices: ChatDeviceOption[];
  selectedDeviceId: string;
  selectedDeviceName?: string;
  onSelectDevice?: (deviceId: string) => void;
  /** An existing session stays on the device that runs it. */
  isDisabled?: boolean;
}

const DeviceLabel = (props: { label: string }) => (
  <>
    <Monitor size={14} aria-hidden />
    <span className="pstdio-composer-workspace-label">{props.label}</span>
  </>
);

/** The device a session runs on, shown before the workspace it runs in. */
export const ChatDeviceMenu = (props: ChatDeviceMenuProps) => {
  const { devices, selectedDeviceId, selectedDeviceName, onSelectDevice, isDisabled = false } = props;
  const selected = devices.find((device) => device.id === selectedDeviceId);
  const label = selected?.current ? "This device" : (selected?.name ?? selectedDeviceName ?? "This device");

  if (isDisabled) {
    return (
      <Tooltip content={`Runs on ${label.toLowerCase() === "this device" ? "this device" : label}`}>
        <Button
          aria-label={label}
          data-testid="session-device"
          className="pstdio-composer-workspace-trigger"
          data-size="xs"
          data-variant="ghost"
          disabled
          focusableWhenDisabled
        >
          <DeviceLabel label={label} />
        </Button>
      </Tooltip>
    );
  }

  if (devices.length < 2) return null;

  return (
    <SearchableMenu
      trigger={
        <Tooltip content="Select device">
          <Button
            data-variant="ghost"
            data-size="xs"
            className="pstdio-composer-workspace-trigger"
            aria-label="Select device"
          >
            <DeviceLabel label={label} />
            <ChevronDown size={14} aria-hidden />
          </Button>
        </Tooltip>
      }
      items={devices.map(
        (device): SearchableMenuItem => ({
          id: device.id,
          label: device.name,
          icon: Monitor,
          isSelected: device.id === selectedDeviceId,
          isDisabled: device.disabled,
          onSelect: () => {
            if (!device.disabled) onSelectDevice?.(device.id);
          },
        }),
      )}
      width="240px"
      showSearch={devices.length > 10}
      searchPlaceholder="Search devices..."
      contentTestId="session-device-options"
      emptyState={
        <ListRow
          asChild
          variant="compact"
          id="empty"
          label="No devices"
          icon={<Monitor size={16} aria-hidden />}
          disabled
        />
      }
    />
  );
};

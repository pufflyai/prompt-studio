import { Chip } from "../../primitives/chip";
import { ResourceBadge } from "../../primitives/resource-badge";
import type { ResourceOption, ResourceRefValue } from "../param-editor.types";

import { selectionOptionIcon } from "./selection-menu";

const openExternal = (href: string) => window.open(href, "_blank", "noreferrer");

const copyToClipboard = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);

interface ResourceChipProps {
  option: ResourceOption;
  onOpenResource?: (ref: ResourceRefValue) => void;
  onRemove?: () => void;
}

// A chip opens its external href in a new tab, opens its internal ref via the host, or
// copies its text to the clipboard — whichever the option declares.
export const ResourceChip = (props: ResourceChipProps) => {
  const { option, onOpenResource, onRemove } = props;
  const isReference = Boolean(option.href || option.ref || option.copyText);

  if (!isReference) {
    return <Chip>{option.name}</Chip>;
  }

  let handleSelect: (() => void) | undefined;
  if (option.href && option.href.length > 0) handleSelect = () => openExternal(option.href!);
  else if (option.ref && onOpenResource) handleSelect = () => onOpenResource(option.ref!);
  else if (option.copyText) handleSelect = () => copyToClipboard(option.copyText!);

  return (
    <ResourceBadge
      fileName={option.name}
      icon={selectionOptionIcon(option, "14px")}
      size="md"
      onSelect={handleSelect ? () => handleSelect() : undefined}
      onRemove={onRemove ? () => onRemove() : undefined}
    />
  );
};

interface ResourceChipListProps {
  options: ResourceOption[];
  onOpenResource?: (ref: ResourceRefValue) => void;
  onRemove?: (optionId: string) => void;
  emptyText?: string;
}

export const ResourceChipList = (props: ResourceChipListProps) => {
  const { options, onOpenResource, onRemove, emptyText } = props;

  if (options.length === 0) {
    return (
      <span style={{ fontSize: "var(--pstdio-font-label)", color: "var(--ui-muted-foreground)" }}>
        {emptyText ?? "None"}
      </span>
    );
  }

  return (
    <div className="pstdio-row" style={{ flexWrap: "wrap", gap: "var(--pstdio-space-2xs)" }}>
      {options.map((option) => (
        <ResourceChip
          key={option.id}
          option={option}
          onOpenResource={onOpenResource}
          onRemove={onRemove ? () => onRemove(option.id) : undefined}
        />
      ))}
    </div>
  );
};

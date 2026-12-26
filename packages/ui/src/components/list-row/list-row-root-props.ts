import type { chakra } from "@chakra-ui/react";
import type { ComponentPropsWithoutRef } from "react";
import type { ListRowItem, ListRowProps } from "./list-row.types";

type ListRowRootProps = ComponentPropsWithoutRef<typeof chakra.div>;

export const computePaddingLeft = (depth: number) => {
  if (depth <= 0) return undefined;
  return `calc(var(--chakra-spacing-1) + ${depth} * 12px)`;
};

// The chevron and the gap after it.
const chevronColumn = "12px + var(--chakra-spacing-2)";

/** Nested tree rows start right of their parent's icon, and rows with and without a chevron line up. */
export const computeTreePaddingLeft = (depth: number, hasChevron: boolean) => {
  if (depth <= 0) return undefined;
  return `calc(var(--chakra-spacing-sm) + ${depth} * 12px${hasChevron ? "" : ` + ${chevronColumn}`})`;
};

export const resolveListRowControls = (
  item: ListRowItem,
  variant: ListRowProps["variant"],
  showExpandToggle: boolean,
) => {
  const hasChildren = (item.children?.length ?? 0) > 0 || item.isContainer === true;
  const hasActions = (item.actions?.length ?? 0) > 0 || (item.contextMenuItems?.length ?? 0) > 0;
  return {
    hasMenuItems: (item.menuItems?.length ?? 0) > 0,
    hasInteractiveAccessories: hasActions || (variant === "collection" && Boolean(item.endContent)),
    showChevron: showExpandToggle && hasChildren,
  };
};

const isFixedHeightDenseVariant = (variant: ListRowProps["variant"]) =>
  variant === "compact" || variant === "full-width" || variant === "empty-state";

export const resolveListRowSizing = (variant: ListRowProps["variant"], hasDescription: boolean) => {
  if (variant === "file" && !hasDescription) return { rowHeight: "6", minHeight: undefined };
  if (variant === "collection" && !hasDescription) {
    return { rowHeight: "collection-row", minHeight: undefined };
  }

  if (isFixedHeightDenseVariant(variant) && !hasDescription) {
    return { rowHeight: "1.75rem", minHeight: undefined };
  }

  return {
    rowHeight: "auto",
    minHeight: variant === "default" ? "2.25rem" : "1.75rem",
  };
};

const createRowBackgroundProps = (input: {
  isSelected: boolean;
  selectedBg: ListRowProps["selectedBg"];
  hoverBg: ListRowProps["hoverBg"];
  tone: NonNullable<ListRowProps["tone"]>;
  variant: ListRowProps["variant"];
  isDisabled: boolean;
}) => ({
  bg: input.isSelected ? input.selectedBg : "transparent",
  _hover: (() => {
    if (input.variant === "empty-state" || input.isDisabled) return { bg: "transparent" };
    if (input.isSelected) return { bg: input.selectedBg };
    if (input.tone === "danger")
      return {
        outline: "1px solid",
        outlineColor: "red.500",
        outlineOffset: "-1px",
      };
    return { bg: input.hoverBg };
  })(),
  _active: input.variant === "empty-state" || input.isDisabled ? { bg: "transparent" } : { bg: input.selectedBg },
});

const rowLabelIds = (labelId: string, hasEndContent: boolean) =>
  hasEndContent ? `${labelId} ${labelId}-end` : labelId;

export const createListRowRootProps = (input: {
  rootProps: ListRowRootProps;
  labelId: string;
  hasDescription?: boolean;
  hasEndContent: boolean;
  rowRole: ListRowRootProps["role"];
  className?: string;
  isSelected: boolean;
  isExpanded: boolean;
  showChevron: boolean;
  rowHeight: ListRowRootProps["height"];
  minHeight: ListRowRootProps["minHeight"];
  verticalPadding: ListRowRootProps["py"];
  paddingLeft: ListRowRootProps["pl"];
  selectedBg: ListRowProps["selectedBg"];
  hoverBg: ListRowProps["hoverBg"];
  tone: NonNullable<ListRowProps["tone"]>;
  isDisabled: boolean;
  variant: ListRowProps["variant"];
}) => {
  const props: ListRowRootProps = {
    "aria-labelledby": input.rootProps["aria-label"] ? undefined : rowLabelIds(input.labelId, input.hasEndContent),
    "aria-describedby": input.hasDescription ? `${input.labelId}-description` : undefined,
    ...input.rootProps,
    role: input.rowRole,
    "aria-selected": input.rootProps["aria-selected"] ?? (input.rowRole === "option" ? input.isSelected : undefined),
    "aria-expanded": input.showChevron ? input.isExpanded : undefined,
    className: input.className ? `group ${input.className}` : "group",
    width: "full",
    minWidth: "0",
    maxWidth: "full",
    height: input.rowHeight,
    minHeight: input.minHeight,
    display: "flex",
    position: "relative",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "xs",
    px: "sm",
    py: input.verticalPadding,
    pl: input.paddingLeft,
    borderRadius: input.variant === "full-width" || input.variant === "collection" ? "0" : "xs",
    ...(input.rowRole?.startsWith("menuitem") ? {} : createRowBackgroundProps(input)),
    cursor: input.variant === "empty-state" || input.isDisabled ? "default" : "pointer",
    overflow: "hidden",
    textAlign: "left",
    color: "inherit",
    textDecoration: "none",
  };
  return props;
};

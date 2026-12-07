import type { CSSProperties, HTMLAttributes } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import type { ListRowProps } from "./list-row.types";

type ListRowRootProps = HTMLAttributes<HTMLElement>;

export const computePaddingLeft = (depth: number) => {
  if (depth <= 0) return undefined;
  return `calc(var(--pstdio-space-xs) + ${depth} * 12px)`;
};

interface ListRowRootInput {
  rootProps: ListRowRootProps;
  legacyStyle: Pick<ListRowProps, "flex" | "minH" | "minW" | "borderBottomWidth" | "borderColor">;
  labelId: string;
  hasDescription: boolean;
  hasEndContent: boolean;
  rowRole: ListRowRootProps["role"];
  className?: string;
  isSelected: boolean;
  isExpanded: boolean;
  showChevron: boolean;
  depth: number;
  selectedBg: ListRowProps["selectedBg"];
  hoverBg: ListRowProps["hoverBg"];
  tone: NonNullable<ListRowProps["tone"]>;
  isDisabled: boolean;
  variant: ListRowProps["variant"];
}

export const createListRowRootProps = (input: ListRowRootInput) => {
  const { rootProps, labelId, hasDescription, hasEndContent, rowRole, isSelected, isExpanded, showChevron } = input;
  const { style, ...root } = rootProps;
  const { flex, minH, minW, borderBottomWidth, borderColor } = input.legacyStyle;
  const labelIds = hasEndContent ? `${labelId} ${labelId}-end` : labelId;
  return {
    ...root,
    role: rowRole,
    "aria-labelledby": root["aria-labelledby"] ?? (root["aria-label"] ? undefined : labelIds),
    "aria-describedby": root["aria-describedby"] ?? (hasDescription ? `${labelId}-description` : undefined),
    "aria-selected": root["aria-selected"] ?? (rowRole === "option" ? isSelected : undefined),
    "aria-expanded": showChevron ? isExpanded : root["aria-expanded"],
    className: input.className ? `group pstdio-list-row ${input.className}` : "group pstdio-list-row",
    "data-list-row-variant": input.variant,
    "data-list-row-tone": input.tone,
    "data-list-row-selected": isSelected || undefined,
    "data-list-row-description": hasDescription || undefined,
    "data-list-row-disabled": input.isDisabled || undefined,
    style: {
      "--pstdio-list-row-indent": computePaddingLeft(input.depth),
      "--pstdio-list-row-selected-bg": semanticUiColor(input.selectedBg),
      "--pstdio-list-row-hover-bg": semanticUiColor(input.hoverBg),
      flex,
      minWidth: minW,
      minHeight: minH,
      borderBottomWidth,
      borderBottomStyle: borderBottomWidth === undefined ? undefined : "solid",
      borderColor: semanticUiColor(borderColor),
      ...style,
    } as CSSProperties,
  };
};

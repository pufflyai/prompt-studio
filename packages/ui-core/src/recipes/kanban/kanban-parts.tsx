/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { MoreHorizontal, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { IconButtonTooltip } from "../../components/icon-button";
import { muted, row } from "../../components/layout";
import { StatusLabel, signalColor } from "../../components/status-label";
import type { KanbanItem, KanbanStage, KanbanViewProps } from "./kanban-types";

export const groupHeader = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-start",
  gap: "var(--pstdio-space-sm)",
  padding: "0 var(--pstdio-space-md)",
  minBlockSize: "var(--pstdio-row-height)",
  fontSize: "var(--pstdio-font-small)",
  fontWeight: "var(--pstdio-font-medium)",
});

const groupCount = css({
  minInlineSize: "var(--pstdio-icon-size)",
  paddingInline: "var(--pstdio-space-xs)",
  lineHeight: "var(--pstdio-icon-size)",
  textAlign: "center",
  borderRadius: "var(--ui-radius)",
  backgroundColor: "var(--ui-muted)",
  color: "var(--ui-muted-foreground)",
  fontVariantNumeric: "tabular-nums",
  fontSize: "var(--pstdio-font-caption)",
});

export const itemTitle = css({ overflow: "hidden", textOverflow: "ellipsis", minInlineSize: 0 });
const itemProperties = css({
  display: "inline-flex",
  alignItems: "center",
  flex: "none",
  flexWrap: "wrap",
  gap: "var(--pstdio-space-xs)",
});
const moveAction = css({ inlineSize: "var(--pstdio-control-height-compact)", padding: 0, flexShrink: 0 });

export const Properties = ({
  item,
  showPriority,
  showOwner,
}: {
  item: KanbanItem;
  showPriority?: boolean;
  showOwner?: boolean;
}) => (
  <span css={itemProperties}>
    {showPriority && item.priority && <StatusLabel label={item.priority} tone={item.priorityTone ?? "neutral"} />}
    {showOwner && item.owner && (
      <span css={[row, muted, { gap: "var(--pstdio-space-xs)", fontSize: "var(--pstdio-font-caption)" }]}>
        <UserRound data-pstdio-icon="small" aria-hidden="true" /> {item.owner}
      </span>
    )}
  </span>
);

export const MoveMenu = <S extends string>({
  item,
  stages,
  onMove,
}: {
  item: KanbanItem<S>;
  stages: readonly KanbanStage<S>[];
  onMove: KanbanViewProps<S>["onMove"];
}) => (
  <Menu>
    <IconButtonTooltip label={`Move ${item.title}`}>
      <MenuTrigger className="pstdio-action-quiet" css={[moveAction]}>
        <MoreHorizontal aria-hidden="true" />
      </MenuTrigger>
    </IconButtonTooltip>
    <MenuContent>
      <MenuGroup>
        <MenuGroupLabel>Move to</MenuGroupLabel>
        {stages.map(({ id, label }) => (
          <MenuItem key={id} value={id} disabled={item.stage === id} onSelect={() => onMove(item.id, id)}>
            {label}
          </MenuItem>
        ))}
      </MenuGroup>
    </MenuContent>
  </Menu>
);

export const GroupLabel = ({ stage: { label, Icon, tone }, count }: { stage: KanbanStage; count: number }) => (
  <>
    {Icon && <Icon data-pstdio-icon="base" css={{ color: signalColor(tone ?? "neutral") }} aria-hidden="true" />}
    {label}
    <span css={groupCount}>{count}</span>
  </>
);

export const PriorityGroups = <S extends string>({
  items,
  enabled,
  renderRows,
}: {
  items: KanbanItem<S>[];
  enabled?: boolean;
  renderRows: (items: KanbanItem<S>[]) => ReactNode;
}) => {
  if (!enabled) return renderRows(items);
  return [...new Set(items.map(({ priority }) => priority))].sort().map((priority) => {
    const group = items.filter((item) => item.priority === priority);
    if (!priority) return <div key="ungrouped">{renderRows(group)}</div>;
    return (
      <div key={`priority:${priority}`} css={{ display: "grid", gap: "var(--ui-spacing)" }}>
        <h4
          css={[
            muted,
            {
              margin: 0,
              paddingInline: "var(--pstdio-space-md)",
              fontSize: "var(--pstdio-font-label)",
              fontWeight: "var(--pstdio-font-medium)",
            },
          ]}
        >
          {priority} priority
        </h4>
        {renderRows(group)}
      </div>
    );
  });
};

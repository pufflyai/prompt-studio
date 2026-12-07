// biome-ignore-all lint/a11y/useSemanticElements: The ticket card contains editable badge buttons.
// biome-ignore-all lint/a11y/noNoninteractiveTabindex: Keyboard focus reveals the agent gate description.
// Draw one ticket card in the graph: gate marker, shorthand, status, and title.
import type { CollectionBadgeItem } from "@pstdio/sdk/extensions";
import { DropIndicator, ResourceContextMenu, Tooltip } from "@pstdio/ui";
import {
  collectDisplayBadges,
  getAttributeValue,
  KanbanRendererCard,
  renderBadgeListDisplay,
} from "@pstdio/ui/kanban-renderer";
import { ShieldCheck } from "lucide-react";
import { useRef } from "react";
import { DEFAULT_TIMELINE_DISPLAY_PROPERTIES } from "../../data/ticket-board";
import type { PlanRow } from "../contracts";
import { timelineTicketPreviewTarget } from "../ticket-preview";
import { card } from "./graph-geometry";
import { graphLayers } from "./graph-layers";
import type { Relation } from "./plan-view";
import { ReviewStatusIcon } from "./status-icon";
import { TicketCardError, type TicketCardInteraction, useTicketCardActions } from "./ticket-card-interaction";
import "./planner-timeline.css";

interface GraphCardProps {
  row: PlanRow;
  x: number;
  y: number;
  relation?: Relation;
  dropBefore: boolean;
  interaction?: TicketCardInteraction;
  onSelect: (id: string) => void;
  onOpenRequests?: (row: PlanRow) => void;
  onDragStart: (id: string) => void;
  onDragOver: () => void;
  onDrop: () => void;
}

export function GraphCard(props: GraphCardProps) {
  const { row, x, y, relation, dropBefore, interaction, ...actions } = props;
  const element = useRef<HTMLDivElement>(null);
  const source = interaction?.rows.get(row.id);
  const menu = useTicketCardActions(interaction, source);
  const fields = interaction?.attributes ?? [];
  const properties = interaction?.displayProperties ?? DEFAULT_TIMELINE_DISPLAY_PROPERTIES;
  const statusBadges = row.status
    ? [{ attributeId: "status", label: row.status.name, icon: row.status.icon, color: row.status.color }]
    : [];
  const badges = source
    ? collectDisplayBadges(
        source,
        fields,
        properties.filter((id) => !["id", "needsAttention", "reviewRequests"].includes(id)),
      )
    : statusBadges;
  const slots = source
    ? fields
        .filter(
          ({ id, displayable }) =>
            displayable &&
            !["needsAttention", "reviewRequests"].includes(id) &&
            interaction?.displayProperties.includes(id),
        )
        .map((field) =>
          renderBadgeListDisplay(field, getAttributeValue(source, field), source, undefined, (id) => {
            const items = source.attributes[field.display!.itemsAttributeId] as CollectionBadgeItem[];
            const item = items.find((item) => item.id === id);
            const target = item?.action ?? item?.target;
            return target ? () => void interaction?.host.call("navigation.open", { target }) : undefined;
          }),
        )
    : [];
  const activate = () => {
    element.current?.focus({ preventScroll: true });
    actions.onSelect(row.id);
    if (interaction) void interaction.host.call("navigation.open", { target: timelineTicketPreviewTarget(row.target) });
  };
  const waiting = row.flags.includes("waiting");
  let opacity = 1;
  if (waiting) opacity = 0.8;
  if (row.done) opacity = 0.6;
  return (
    <ResourceContextMenu actions={menu.actions} keepMountedWhenEmpty>
      <div
        ref={element}
        data-ticket={row.id}
        role="button"
        tabIndex={0}
        aria-label={`${row.shorthand} ${row.title}`}
        onPointerEnter={menu.refresh}
        onPointerMove={menu.refresh}
        onPointerDown={menu.refresh}
        onFocus={menu.refresh}
        onContextMenu={menu.refresh}
        onKeyDown={(event) => {
          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            activate();
          }
        }}
        style={{
          position: "absolute",
          left: x,
          top: y,
          width: card.width,
          zIndex: relation ? graphLayers.hierarchyNode : graphLayers.node,
          opacity,
        }}
        title={`${row.shorthand} ${row.title}`}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          actions.onDragOver();
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          actions.onDrop();
        }}
      >
        {/* The shared placement indicator marks the insertion point in the gap above the card. */}
        {dropBefore ? <DropIndicator style={{ top: -12 }} /> : null}
        <KanbanRendererCard
          eyebrow={
            !interaction || interaction.displayProperties.includes("id")
              ? [...row.ancestors, row].map(({ shorthand }) => shorthand).join("/")
              : undefined
          }
          title={row.title}
          isSelected={relation === "selected"}
          badges={badges}
          onBadgeChange={interaction ? menu.onBadgeChange : undefined}
          customSlots={[
            ...slots,
            properties.includes("needsAttention") ? (
              <ReviewStatusIcon
                key="review"
                row={row}
                onOpen={actions.onOpenRequests ? () => actions.onOpenRequests?.(row) : undefined}
              />
            ) : null,
            row.gate ? <GateMark key="gate" /> : null,
          ]}
          onClick={activate}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", row.id);
            actions.onDragStart(row.id);
          }}
        />
        <TicketCardError error={menu.error} />
      </div>
    </ResourceContextMenu>
  );
}

function GateMark() {
  return (
    <Tooltip content="Agent gate · review dependencies and update the plan">
      <span role="img" aria-label="Agent gate" tabIndex={0} className="planner-ticket-gate">
        <ShieldCheck size={14} aria-hidden="true" />
        <span>GATE</span>
      </span>
    </Tooltip>
  );
}

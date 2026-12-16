import { type KanbanRendererProps, useKanbanRendererStore } from "@pstdio/ui/kanban-renderer";
import { useEffect, useState } from "react";
import type { KanbanRendererSettings, RegisteredKanbanRendererContribution, WorkbenchCore } from "../../model";
import { rendererQueryKey } from "../renderer-query-key";
import { BoardLane, type LaneRow } from "./board-lane";

export const useBoardLane = (
  workbench: WorkbenchCore,
  ownerKey: string,
  storageKey: string,
  resource: string | undefined,
  settings: KanbanRendererSettings,
  visible: boolean,
  context: Pick<import("@pstdio/sdk/extensions").KanbanLaneQuery, "filter" | "sorts">,
  contribution: RegisteredKanbanRendererContribution,
) => {
  const activeView = useKanbanRendererStore(storageKey, (state) => state.activeViewId);
  const candidate = contribution.lane;
  const extensionLaneAvailable = Boolean(
    visible &&
      candidate &&
      settings.viewMode === "board" &&
      (!candidate.columnGrouping || candidate.columnGrouping === settings.columnGrouping),
  );
  const lane = extensionLaneAvailable && settings.swimlanes === "extension" ? candidate : undefined;
  const laneScope = rendererQueryKey([
    ownerKey,
    storageKey,
    resource,
    activeView,
    lane?.extensionId,
    settings.columnGrouping,
  ]);
  const [lastResults, setLastResults] = useState<{ scope: string; rule?: LaneRow["rule"]; columnKeys: string[] }>();
  const results = lane && lastResults?.scope === laneScope ? lastResults : undefined;
  const laneBase = lane && results?.rule ? { extensionId: lane.extensionId, rule: results.rule } : undefined;
  const [picked, setPicked] = useState<{ scope: string; row: LaneRow }>();
  const selected = picked?.scope === laneScope ? picked.row : undefined;
  useEffect(() => {
    return () => setPicked((value) => (value?.scope === laneScope ? undefined : value));
  }, [laneScope]);
  const laneSelection =
    lane && selected ? { extensionId: lane.extensionId, rowId: selected.id, rule: selected.rule } : undefined;
  const renderLane: KanbanRendererProps["renderLane"] = lane
    ? (columns, eligibleKeys) => (
        <BoardLane
          key={laneScope}
          laneScope={laneScope}
          context={context}
          onResults={(rule, columnKeys) =>
            setLastResults((old) => {
              const next = { scope: laneScope, rule, columnKeys };
              return rendererQueryKey(old) === rendererQueryKey(next) ? old : next;
            })
          }
          columns={columns}
          eligibleKeys={eligibleKeys}
          lane={lane}
          selected={selected}
          onSelect={(row) => setPicked(row ? { scope: laneScope, row } : undefined)}
          onRefresh={(id, row) =>
            setPicked((old) => {
              if (old?.scope !== laneScope || old.row.id !== id) return old;
              if (!row) return undefined;
              return rendererQueryKey(old.row) === rendererQueryKey(row) ? old : { scope: laneScope, row };
            })
          }
          workbench={workbench}
          ownerKey={ownerKey}
          contribution={contribution}
        />
      )
    : undefined;
  const laneKey = lane ? rendererQueryKey([laneScope, laneBase, laneSelection]) : undefined;
  return { extensionLaneAvailable, renderLane, laneKey, laneSelection, laneBase, laneColumnKeys: results?.columnKeys };
};

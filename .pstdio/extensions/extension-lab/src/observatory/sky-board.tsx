import { Stack } from "@chakra-ui/react";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { Board } from "@pstdio/ui/kanban-renderer";
import { AltitudeChart } from "./altitude-chart";
import { attributesOf, type PlannedTarget, targetAttributes } from "./data";
import { openTarget } from "./refs";

/**
 * The board of the Plan page, imported as a component. Search, filters, grouping and keyboard
 * control come with it; only the card changes.
 */
export const SkyBoard = ({
  host,
  projectId = "",
  targets,
}: {
  host: GuestHost;
  projectId?: string;
  targets: PlannedTarget[];
}) => {
  const byId = new Map(targets.map((target) => [target.id, target]));
  const open = (id: string) => {
    const target = byId.get(id);
    if (!target) return;
    void host.call("navigation.open", { target: openTarget(target, { extensionId: host.extensionId!, projectId }) });
  };
  return (
    <Board
      storageKey="observatory-sky"
      itemLabel="Target"
      attributes={targetAttributes}
      rows={targets.map((target) => ({ id: target.id, title: target.name, attributes: attributesOf(target) }))}
      defaultSettings={{
        viewMode: "board",
        columnGrouping: "kind",
        rowGrouping: "none",
        displayProperties: ["status", "highest"],
      }}
      onRowClick={(row) => open(row.id)}
      renderCard={(row, body) => {
        const target = byId.get(row.id);
        return (
          <Stack gap="sm">
            {target ? <AltitudeChart target={target} height="64px" /> : null}
            {body}
          </Stack>
        );
      }}
    />
  );
};

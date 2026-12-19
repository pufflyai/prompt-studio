import type { KanbanRendererRow } from "../../model";
import { hasLiveStatus } from "../../shell/shared/use-live-resource-refresh";

const liveBadge = (item: unknown) =>
  typeof item === "object" && item !== null && "resource" in item && hasLiveStatus(item.resource);

export const hasLiveRow = (row: KanbanRendererRow): boolean =>
  hasLiveStatus(row.resource) ||
  Object.values(row.attributes).some((value) => Array.isArray(value) && value.some(liveBadge)) ||
  Boolean(row.children?.some(hasLiveRow));

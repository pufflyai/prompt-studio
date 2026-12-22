import type { CollectionQueryField } from "@pstdio/sdk/data";
import type { ViewRef } from "@pstdio/sdk/extensions";

export const ticketBoard: ViewRef = { kind: "view", id: "tickets" };

// The board shows hierarchical IDs. Its nested lanes require an exact parent match.
export const ticketBoardQueryFields = {
  id: { field: "breadcrumb", kind: "string" },
  parentId: {
    field: "parentId",
    kind: "string",
    filter: ({ condition, value }) =>
      condition === "is" && typeof value === "string" ? { field: "parentId", op: "eq", value } : undefined,
  },
} satisfies Record<string, CollectionQueryField>;

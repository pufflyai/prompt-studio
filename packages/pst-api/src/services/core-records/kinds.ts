import { savedViewsKind } from "@pstdio/sdk/extensions";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import { historyKinds } from "./history/kinds";
import { resourceNumberKinds } from "./resource-numbers/kinds";

/** Host-owned data shares each space's items, query indexes and durable queue. */
export const coreKinds = {
  ...historyKinds,
  "history-reference": {},
  project: {},
  automation: {},
  view: savedViewsKind,
  seen: {},
  migration: { indexes: [{ equality: ["owner"] }] },
  preference: {
    indexes: [
      { equality: ["namespace", "present"], orderBy: ["key"] },
      { equality: ["extensionId", "present"] },
      { equality: ["present"] },
    ],
  },
  ...resourceNumberKinds,
  activity: {
    indexes: [
      { equality: ["type", "scope"], orderBy: ["createdAt"] },
      { equality: ["type", "scope", "retryKey"] },
      { equality: ["type", "scope", "kind", "root", "resolved"] },
    ],
    refs: "links",
  },
  "published-extension": { indexes: [{ equality: ["type", "removed"], orderBy: ["extensionId"] }] },
} as const satisfies RecordKindDeclarations;

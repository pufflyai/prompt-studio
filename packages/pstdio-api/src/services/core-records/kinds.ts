import type { RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import { historyKinds } from "./history/kinds";

/** Host-owned data shares each space's items, query indexes and durable queue. */
export const coreKinds = {
  ...historyKinds,
  project: {},
  migration: { indexes: [{ equality: ["owner"] }] },
  preference: {
    indexes: [
      { equality: ["namespace", "present"], orderBy: ["key"] },
      { equality: ["extensionId", "present"] },
      { equality: ["present"] },
    ],
  },
  "resource-prefix": { indexes: [{ equality: ["prefix"] }] },
  "resource-number": {
    indexes: [
      { equality: ["prefix"], orderBy: ["value"] },
      { equality: ["extensionId", "resourceKind"], orderBy: ["resourceId"] },
    ],
    refs: "links",
  },
  activity: {
    indexes: [
      { equality: ["scope"], orderBy: ["createdAt"] },
      { equality: ["scope", "retryKey"] },
      { equality: ["scope", "kind", "root", "resolved"] },
    ],
    refs: "links",
  },
  "published-extension": { indexes: [{ equality: ["type"], orderBy: ["extensionId"] }] },
} as const satisfies RecordKindDeclarations;

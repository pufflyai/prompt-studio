import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";

export const resourceNumberKinds = {
  "resource-prefix": { indexes: [{ equality: ["prefix"] }, { equality: ["extensionId", "resourceKind"] }] },
  "resource-number": {
    indexes: [
      { equality: ["prefix"], orderBy: ["value"] },
      { equality: ["extensionId", "resourceKind"], orderBy: ["resourceId"] },
      { equality: ["extensionId", "operationKey"], orderBy: ["resourceId"] },
    ],
    refs: "links",
  },
} as const satisfies RecordKindDeclarations;

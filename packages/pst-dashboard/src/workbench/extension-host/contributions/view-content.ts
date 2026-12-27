import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";

type View = WorkbenchExtensionMetadata["views"][number];

export const viewComposition = ({
  presentation,
  content,
  extensionId,
}: Pick<View, "presentation" | "content" | "extensionId">) => ({
  presentation,
  ...(content && { content: { extensionId, children: content } }),
});

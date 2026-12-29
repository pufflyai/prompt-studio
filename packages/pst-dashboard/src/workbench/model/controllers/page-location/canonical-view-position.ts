import type { FileRendererSectionTarget, FileSourcePosition } from "@pstdio/sdk/extensions";

export const canonicalSection = (section: FileRendererSectionTarget | undefined) => {
  if (!section) return undefined;
  const anchors = section.anchors.map((anchor) =>
    Object.freeze({
      id: anchor.id,
      heading: anchor.heading,
      ...(anchor.occurrence !== undefined ? { occurrence: anchor.occurrence } : {}),
    }),
  );
  return Object.freeze({ anchors: Object.freeze(anchors) }) as FileRendererSectionTarget;
};

export const canonicalPosition = (position: FileSourcePosition) =>
  Object.isFrozen(position)
    ? position
    : Object.freeze({
        line: position.line,
        ...(position.column !== undefined ? { column: position.column } : {}),
        ...(position.endLine !== undefined ? { endLine: position.endLine } : {}),
        ...(position.endColumn !== undefined ? { endColumn: position.endColumn } : {}),
      });

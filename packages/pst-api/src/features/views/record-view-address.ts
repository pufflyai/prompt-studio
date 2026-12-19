import type { BoardView, BoardViews } from "pstdio-api-contracts";
import { BoardViewError } from "./view-rules";

interface ViewOwner {
  extensionId: string;
  storageKind: string;
}
const prefix = "record-view:";

/** Native collections have a global row key; Records identities are local to an owner and space. */
export const recordViewAddress = (projectId: string, owner: ViewOwner, id: string) =>
  prefix + Buffer.from(JSON.stringify([1, projectId, owner.extensionId, owner.storageKind, id])).toString("base64url");

export const parseRecordViewAddress = (projectId: string, address: string) => {
  try {
    if (!address.startsWith(prefix)) throw new Error("Missing address prefix");
    const value: unknown = JSON.parse(Buffer.from(address.slice(prefix.length), "base64url").toString());
    if (
      Array.isArray(value) &&
      value.length === 5 &&
      value[0] === 1 &&
      value[1] === projectId &&
      value.slice(1).every((part) => typeof part === "string" && part.length > 0)
    )
      return { ownerId: value[2] as string, kind: value[3] as string, id: value[4] as string };
  } catch {
    /* Invalid addresses are unavailable identities, including in another project. */
  }
  throw new BoardViewError("View not found", 404);
};

export const localViewId = (projectId: string, owner: ViewOwner, address: string, status: 400 | 404 = 400) => {
  try {
    const decoded = parseRecordViewAddress(projectId, address);
    if (decoded.ownerId === owner.extensionId && decoded.kind === owner.storageKind) return decoded.id;
  } catch {
    /* Use the mutation's validation status for a foreign address. */
  }
  throw new BoardViewError("The view does not belong to this board", status);
};

export const nativeView = (projectId: string, owner: ViewOwner, view: BoardView) => ({
  ...view,
  id: recordViewAddress(projectId, owner, view.id),
});

export const nativeViews = (projectId: string, owner: ViewOwner, result: BoardViews) => ({
  views: result.views.map((view) => nativeView(projectId, owner, view)),
  defaultViewId: recordViewAddress(projectId, owner, result.defaultViewId),
});

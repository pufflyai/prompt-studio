import type { Meta } from "pstdio-records";
import { requestHash } from "./identity";
import type { RecordsSpace } from "./types";

export const segment = (value: string) => {
  if (!value || value === "." || value === ".." || /[/\\\0]/.test(value))
    throw new Error("Invalid records space identity");
  return value;
};
export const privateFile = (userId: string) => {
  if (typeof userId !== "string" || !userId || userId.includes("\0")) throw new Error("Invalid private records owner");
  // The opaque identity includes manager origin and account; it is never a pathname segment.
  return `private-${requestHash(userId)}.db`;
};
export const spaceFile = (space?: RecordsSpace) => {
  if (space?.type === "private") return privateFile(space.userId);
  if (space?.type === "local-unclaimed") return "local-unclaimed.db";
  return "project.db";
};

export const awaitsRelay = (meta: Meta) => meta.joined || meta.legacy?.state === "converted";

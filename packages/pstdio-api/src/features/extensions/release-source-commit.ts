import type { GitExtensionOrigin } from "./extension-catalog";
export const expectedSourceCommit = (origin: Pick<GitExtensionOrigin, "ref">) =>
  /^[0-9a-f]{40}$/.test(origin.ref) ? origin.ref : undefined;
export const verifySourceCommit = (actual: string, expected: string | undefined) => {
  if (expected !== undefined && actual !== expected)
    throw new Error("Extension source commit differs from the trusted release commit.");
};

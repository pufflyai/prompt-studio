import { isValidLocalContributionId } from "pstdio-api-contracts/extension-kernel";
export const ID_SEGMENT_PATTERN = /^[a-z][a-z0-9-]*$/;
export const isValidContract = (owner: string, localId: string) => {
  const parts = owner.split(".");
  return (
    parts.length === 2 && parts.every((part) => ID_SEGMENT_PATTERN.test(part)) && isValidLocalContributionId(localId)
  );
};

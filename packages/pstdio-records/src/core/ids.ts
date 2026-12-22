import { randomBytes } from "node:crypto";
export const newId = (prefix = "") => prefix + randomBytes(10).toString("base64url");
export const bucketOf = (id: string, buckets: number) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return h % buckets;
};

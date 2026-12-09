import { browserPaintCacheIdentity } from "./browser-session";

interface PaintAccountAuthority {
  accountId?: string;
  accountOrigin?: string;
}
const key = (baseUrl: string) => `pstdio.paint-account:${browserPaintCacheIdentity(baseUrl)}`;
/** Last accepted display namespace only. Every live read still uses the current runtime session. */
export const readPaintAccountAuthority = (baseUrl: string): PaintAccountAuthority => {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(key(baseUrl)) ?? "null");
    if (typeof value?.accountId !== "string") return { accountId: "local" };
    if (value.accountOrigin !== undefined && typeof value.accountOrigin !== "string") return { accountId: "local" };
    return { accountId: value.accountId, accountOrigin: value.accountOrigin };
  } catch {
    return { accountId: "local" };
  }
};
export const rememberPaintAccountAuthority = (baseUrl: string, value: PaintAccountAuthority) => {
  globalThis.localStorage?.setItem(key(baseUrl), JSON.stringify(value));
};

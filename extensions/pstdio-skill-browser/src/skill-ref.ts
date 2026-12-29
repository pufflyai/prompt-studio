import { qualifyRef } from "@pstdio/sdk/extensions";

const extensionId = "pstdio.pstdio-skill-browser";
export const skillPageRef = qualifyRef(extensionId, { kind: "page", id: "skill" } as const);

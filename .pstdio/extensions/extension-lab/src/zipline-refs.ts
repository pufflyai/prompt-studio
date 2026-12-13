import { qualifyRef } from "@pstdio/sdk/extensions";

export const ziplineInspector = qualifyRef("pstdio.extension-lab", {
  kind: "page-slot",
  page: { kind: "page", id: "zipline" },
  id: "inspector",
});

import { createReactView } from "@pstdio/sdk/extensions/react";
import { installPrismGlobal } from "@pstdio/ui";
import { lazy, Suspense } from "react";
import type { ExampleProps } from "../view-context";

// The editor reads the global Prism while it loads, so Prism has to be installed first.
const Document = lazy(async () => {
  await installPrismGlobal();
  const { ScribbleDocument } = await import("../apps/scribble-document");
  return { default: ScribbleDocument };
});
export default createReactView<ExampleProps>((view) => (
  <Suspense>
    <Document {...view} />
  </Suspense>
));

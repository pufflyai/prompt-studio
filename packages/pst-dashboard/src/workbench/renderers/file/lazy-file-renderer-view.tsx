import { installPrismGlobal } from "@pstdio/ui";
import { type ComponentProps, lazy, Suspense } from "react";
import { FileRendererLoading } from "./file-renderer-loading";
import type { WorkbenchFileRendererView as FileView } from "./file-renderer-view";

const File = lazy(async () => {
  await installPrismGlobal();
  return { default: (await import("./file-renderer-view")).WorkbenchFileRendererView };
});

export const WorkbenchFileRendererView = (props: ComponentProps<typeof FileView>) => (
  <Suspense fallback={<FileRendererLoading />}>
    <File {...props} />
  </Suspense>
);

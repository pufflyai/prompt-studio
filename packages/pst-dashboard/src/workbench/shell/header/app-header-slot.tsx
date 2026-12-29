import { Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import type { WorkbenchCore } from "../../model";
import { useModeChrome } from "../region/use-mode-chrome";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ControlSlot } from "./control-slot";

/** Host chrome renders this to show Main's location in its own header, with the host's `root` as the first crumb. */
export const WorkbenchAppHeaderSlot = (props: { workbench: WorkbenchCore; root?: ReactNode }) => {
  const { workbench, root } = props;
  const chrome = useModeChrome(workbench, "nav");
  const hasTrail = useWorkbenchStore(workbench.breadcrumbs.store, (state) => Boolean(state.items?.length));
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  return (
    <>
      <ControlSlot name="app-header-history" flexShrink="0" />
      {fullscreen ? null : root}
      {root && hasTrail && !chrome && !fullscreen ? (
        <Text as="span" aria-hidden color="fg.muted" flexShrink="0">
          /
        </Text>
      ) : null}
      <ControlSlot name="app-header" flex="1" h="full" gap="xs" />
    </>
  );
};

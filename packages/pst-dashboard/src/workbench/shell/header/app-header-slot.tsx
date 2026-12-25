import type { WorkbenchCore } from "../../model";
import { ControlSlot } from "./control-slot";
import { useSingleHeader } from "./use-single-header";

/** Host chrome renders this beside the project. A mode with a single header puts its location and controls here. */
export const WorkbenchAppHeaderSlot = ({ workbench }: { workbench: WorkbenchCore }) =>
  useSingleHeader(workbench) ? <ControlSlot name="app-header" flex="1" h="full" gap="xs" /> : null;

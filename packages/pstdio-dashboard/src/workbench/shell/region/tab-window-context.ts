import { createContext } from "react";
import type { WorkbenchTabTarget } from "../../model/controllers/composition/open-workbench-tab";

export const WorkbenchTabWindowContext = createContext<((target: WorkbenchTabTarget) => Promise<void>) | undefined>(
  undefined,
);

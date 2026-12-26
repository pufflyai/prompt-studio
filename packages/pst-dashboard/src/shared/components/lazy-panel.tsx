import type { FunctionComponent } from "react";
import { reportClientError } from "@/lib/client-errors";
import { createLazyPanel } from "@/workbench/public/react";

export const lazyPanel = <Props extends object>(load: () => Promise<{ default: FunctionComponent<Props> }>) =>
  createLazyPanel(load, (error) => void reportClientError(error));

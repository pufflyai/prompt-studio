import { EnvironmentProvider } from "@chakra-ui/react";
import type { ReactNode } from "react";

const root = Object.assign(new EventTarget(), {
  nodeType: 9,
  defaultView: Object.assign(new EventTarget(), { HTMLElement: class {} }),
  getElementById: () => null,
  body: { nodeType: 1, children: [] },
  getRootNode: () => root,
}) as unknown as Document;

/** Tooltips look for the document they open in, which the test renderer does not have. */
export const TestEnvironment = ({ children }: { children: ReactNode }) => (
  <EnvironmentProvider value={root}>{children}</EnvironmentProvider>
);

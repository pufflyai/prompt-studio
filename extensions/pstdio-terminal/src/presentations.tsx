import { composeView } from "@pstdio/sdk/extensions/components";

export const terminalPresentation = composeView("terminal", ({ unavailable, session }) => (
  <>
    {unavailable}
    {session}
  </>
));

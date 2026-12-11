import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TerminalSessionNotice } from "@/components/terminal/terminal-session-notice";
import { createExamples } from "../../create-examples";

const meta = {
  component: TerminalSessionNotice,
  render: (args) => (
    <Box position="relative" width="full" maxWidth="2xl" height="xs" bg="bg.subtle">
      <TerminalSessionNotice {...args} />
    </Box>
  ),
} satisfies CanvasMeta<typeof TerminalSessionNotice>;
export const OpeningTerminal: CanvasFrame<typeof meta> = {
  id: "components-terminal--opening-terminal",
};
export const TerminalOpenUnconfirmed: CanvasFrame<typeof meta> = {
  id: "components-terminal--terminal-open-unconfirmed",
  args: { error: { message: "The terminal connection closed before the session opened." } },
};

export const TerminalSessionNoticeExamples = createExamples(meta, { OpeningTerminal, TerminalOpenUnconfirmed });

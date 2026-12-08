import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type {
  NativeDocumentSession,
  NativeDocumentSessionSnapshot,
} from "pstdio-dashboard/workbench-source/model/native-documents/native-document-session.ts";
import { createWorkbenchPresence } from "pstdio-dashboard/workbench-source/model/presence/workbench-presence.ts";
import { NativeMarkdownFileEditor } from "pstdio-dashboard/workbench-source/renderers/file/native-markdown-file-editor.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { StrictMode } from "react";
import * as Y from "yjs";

const createStorySession = (offline = false): NativeDocumentSession => {
  const document = new Y.Doc();
  document.getText("content").insert(0, "# Build together\n\nStart with the next step.");
  let state: NativeDocumentSessionSnapshot = { document, pending: false, connected: !offline, participants: [] };
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<NativeDocumentSessionSnapshot>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };
  const acknowledge = async () => {
    publish({ pending: false, connected: true, error: undefined });
  };
  document.on("update", () => {
    publish({ pending: true });
    if (state.connected)
      queueMicrotask(() => {
        publish({ pending: false });
      });
    else publish({ error: "Changes are waiting to be saved." });
  });
  return {
    setOpen: () => {},
    setSelection: async () => {},
    start: async () => {},
    flush: acknowledge,
    retry: acknowledge,
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    close: async () => {
      document.destroy();
      listeners.clear();
    },
  };
};
const meta = {
  title: "Product/Workbench/File editor/Native Markdown editor",
  component: NativeMarkdownFileEditor,
  args: { presence: createWorkbenchPresence(), open: true },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box h="lg">
          <Story />
        </Box>
      </WorkbenchThemeProvider>
    ),
  ],
  description:
    "The host session owns text and local-save acknowledgement. These local story fixtures illustrate view states; real transport is checked separately.",
} satisfies CanvasMeta<typeof NativeMarkdownFileEditor>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Editing: Story = {
  id: "renderers-native-markdown-file-editor--editing",
  args: { connect: () => createStorySession() },
};
export const Reconnecting: Story = {
  id: "renderers-native-markdown-file-editor--reconnecting",
  args: { connect: () => createStorySession(true) },
};
export const StrictEffects: Story = {
  id: "renderers-native-markdown-file-editor--strict-effects",
  ...Editing,
  render: (args) => (
    <StrictMode>
      <NativeMarkdownFileEditor {...args} />
    </StrictMode>
  ),
};

import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { StrictMode, useState } from "react";
import * as Y from "yjs";
import type {
  NativeDocumentSession,
  NativeDocumentSessionSnapshot,
} from "../../../../model/native-documents/native-document-session";
import { createWorkbenchPresence } from "../../../../model/presence/workbench-presence";
import { NativeMarkdownFileEditor } from "../../../../renderers/file/native-markdown-file-editor";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

const initialSource = "# Build together\n\nStart with the next step.";

const createStorySession = (offline = false, onChange?: (source: string) => void): NativeDocumentSession => {
  const document = new Y.Doc();
  document.getText("content").insert(0, initialSource);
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
    onChange?.(document.getText("content").toString());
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

export const SelectionToolbarWithStrikethrough: Story = {
  id: "renderers-native-markdown-file-editor--selection-toolbar-with-strikethrough",
  args: Editing.args,
  name: "Selection toolbar with strikethrough",
  description: "Select a word and toggle Strikethrough. The Markdown below shows the saved text.",
  render: function SelectionToolbar(args) {
    const [source, setSource] = useState(initialSource);
    return (
      <>
        <Box h="xs">
          <NativeMarkdownFileEditor {...args} connect={() => createStorySession(false, setSource)} />
        </Box>
        <output aria-label="Markdown source">{source}</output>
      </>
    );
  },
};

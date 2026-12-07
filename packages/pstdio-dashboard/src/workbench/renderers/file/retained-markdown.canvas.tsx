import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { LazyMarkdownEditor } from "@pstdio/ui/rich-text";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";

const documents = [
  { id: "ticket", title: "TEL-1 Ticket", label: "Ticket" },
  { id: "attachment", title: "scroll-proof.md", label: "Attachment" },
];
const RetainedMarkdown = () => (
  <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", width: "48rem" }}>
    <p className="dashboard-label-small" style={{ fontWeight: 400 }}>
      Scroll each document, switch tabs, then return to the same place.
    </p>
    <Tabs defaultValue="ticket" style={{ display: "flex", flexDirection: "column", height: "24rem" }}>
      <TabsList>
        {documents.map(({ id, title }) => (
          <TabsTab key={id} value={id}>
            {title}
          </TabsTab>
        ))}
      </TabsList>
      {documents.map(({ id, label }) => (
        <TabsPanel key={id} value={id} keepMounted style={{ padding: 0, flex: "1", minHeight: 0, overflow: "hidden" }}>
          <div data-retained-document={id} style={{ height: "100%" }}>
            <LazyMarkdownEditor
              isEditable
              defaultState={Array.from({ length: 100 }, (_, index) => `${label} paragraph ${index + 1}`).join("\n\n")}
            />
          </div>
        </TabsPanel>
      ))}
    </Tabs>
  </div>
);
export default {
  title: "UI V1/Product/Workbench/File editor/Retained Markdown",
  component: RetainedMarkdown,
  description:
    "Synthetic ticket and attachment. Returning to a retained view preserves its document DOM and independent scroll position while public editing authority is reacquired. Existing editor and tab appearance is unchanged; no real project records are created.",
} satisfies CanvasMeta;
export const IndependentScroll: CanvasFrame = {};

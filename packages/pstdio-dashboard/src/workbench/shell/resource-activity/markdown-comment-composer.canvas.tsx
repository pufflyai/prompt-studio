import { Text } from "@chakra-ui/react";
import { ScopedPopover as Popover, Portal, Tooltip } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { MessageSquare } from "lucide-react";
import { useRef, useState } from "react";
import { MarkdownCommentComposer, type PassageCommentDraft } from "./markdown-comment-composer";

const quote = "fuller pipeline (with listening and demand)";
const SelectionCommentExample = ({ failPost = false }: { failPost?: boolean }) => {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [posted, setPosted] = useState<string>();
  const [draft, setDraft] = useState<PassageCommentDraft>(() => ({
    selection: {
      text: quote,
      start: { line: 1, column: 1 },
      end: { line: 1, column: quote.length + 1 },
      rect: new DOMRect(),
      anchor: { start: "demo-start", end: "demo-end" },
    },
    body: "",
    key: crypto.randomUUID(),
  }));
  const content = useRef<HTMLDivElement>(null);
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)", maxWidth: "45rem" }}
    >
      <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
        Running e2e benchmarks
      </p>
      <p>
        <Text as="mark" bg="bg.accent-primary.medium" color="text.selectable.primary">
          {quote}
        </Text>
      </p>
      <div
        className="workbench-floating-label"
        style={{ display: "flex", alignItems: "center", gap: "var(--ui-spacing)", width: "fit-content" }}
      >
        <Popover.Root
          open={open}
          onOpenChange={({ open }) => {
            if (!busy) setOpen(open);
          }}
          initialFocusEl={() => content.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
          positioning={{ placement: "bottom-start" }}
        >
          <Tooltip content="Comment">
            <Popover.Trigger asChild>
              <SdkButton data-size="xs" data-variant="ghost" aria-label="Comment">
                <MessageSquare />
              </SdkButton>
            </Popover.Trigger>
          </Tooltip>
          <Portal>
            <Popover.Positioner>
              <Popover.Content ref={content} aria-label="Comment on selection" w="popover-panel" p="0" borderWidth="0">
                <MarkdownCommentComposer
                  draft={draft}
                  busy={busy}
                  onBusyChange={setBusy}
                  onChange={setDraft}
                  onPosted={() => setOpen(false)}
                  publish={async ({ body }) => {
                    if (failPost) throw new Error("Your text is kept. Try again.");
                    setPosted(body);
                  }}
                />
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      </div>
      {posted && <p>{posted}</p>}
    </div>
  );
};
export default {
  title: "UI V1/Resource Activity/Markdown selection comment",
  component: SelectionCommentExample,
  controls: { failPost: { type: "boolean", label: "Fail posting" } },
};
export const Compose = { render: (args: { failPost?: boolean }) => <SelectionCommentExample {...args} /> };

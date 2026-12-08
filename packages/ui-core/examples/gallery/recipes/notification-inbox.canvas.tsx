import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { IconButtonTooltip, NotificationInbox, type NotificationInboxItem } from "@pstdio/ui-core/components";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { useState } from "react";
import { Gallery } from "../gallery-frame";

const initial: NotificationInboxItem[] = [
  {
    id: "review",
    title: "Changes need review",
    description: "The dashboard branch is ready for feedback.",
    priority: "High",
    context: "Workbench",
    time: "2 minutes ago",
    unread: true,
    actions: [{ id: "approve", label: "Approve" }],
  },
  {
    id: "build",
    title: "Build complete",
    context: "Preview",
    time: "15 minutes ago",
    actions: [{ id: "open", label: "Open preview" }],
  },
  {
    id: "handoff",
    title: "Keyboard pass finished",
    context: "Accessibility",
    time: "Yesterday",
    unread: false,
  },
];

const Example = ({ theme }: { theme: CanvasTheme }) => {
  const [items, setItems] = useState(initial);
  const [status, setStatus] = useState("");
  const dismiss = (item: NotificationInboxItem) => setItems((current) => current.filter(({ id }) => id !== item.id));
  return (
    <Gallery canvasTheme={theme}>
      <Dialog defaultOpen>
        <DialogTrigger>Notifications</DialogTrigger>
        <DialogContent style={{ inlineSize: "min(25rem, calc(100vw - 2rem))" }}>
          <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <DialogTitle>Notifications</DialogTitle>
            <IconButtonTooltip label="Close notifications">
              <DialogClose className="pstdio-action-quiet">
                <X aria-hidden="true" />
              </DialogClose>
            </IconButtonTooltip>
          </header>
          <NotificationInbox
            groups={[
              { id: "attention", label: "Needs attention", items: items.filter((item) => item.priority) },
              { id: "other", label: "Other", items: items.filter((item) => !item.priority) },
            ]}
            onOpen={(item) => setStatus(item.title)}
            onDismiss={dismiss}
            onUnreadChange={({ id }, unread) =>
              setItems((current) => current.map((item) => (item.id === id ? { ...item, unread } : item)))
            }
            onAction={(item, action) => {
              setStatus(action.label);
              dismiss(item);
            }}
          />
          {status && <output>{status}</output>}
        </DialogContent>
      </Dialog>
    </Gallery>
  );
};
export default { title: "Recipes/Notification inbox" } satisfies CanvasMeta;
export const Inbox = { render: (_args, { theme }) => <Example theme={theme} /> } satisfies CanvasFrame;

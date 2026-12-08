import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { NotificationInbox, type NotificationInboxItem } from "@pstdio/ui-core/components";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@ui-sdk/react/dialog";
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
];

const Example = ({ theme }: { theme: CanvasTheme }) => {
  const [items, setItems] = useState(initial);
  const [status, setStatus] = useState("");
  const dismiss = (item: NotificationInboxItem) => setItems((current) => current.filter(({ id }) => id !== item.id));
  return (
    <Gallery canvasTheme={theme}>
      <Dialog defaultOpen>
        <DialogTrigger>Notifications</DialogTrigger>
        <DialogContent>
          <DialogTitle>Notifications</DialogTitle>
          <NotificationInbox
            groups={[
              { id: "attention", label: "Needs attention", items: items.filter((item) => item.priority) },
              { id: "other", label: "Other", items: items.filter((item) => !item.priority) },
            ]}
            onOpen={(item) => setStatus(item.title)}
            onDismiss={dismiss}
            onAction={(item, action) => {
              setStatus(action.label);
              dismiss(item);
            }}
          />
          {status && <output>{status}</output>}
          <DialogClose>Close</DialogClose>
        </DialogContent>
      </Dialog>
    </Gallery>
  );
};
export default { title: "Recipes/Notification inbox" } satisfies CanvasMeta;
export const Inbox = { render: (_args, { theme }) => <Example theme={theme} /> } satisfies CanvasFrame;

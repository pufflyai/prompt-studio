import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  EmptyState,
  Field,
  FieldLabel,
  IconButton,
  Input,
  ListRowButton,
  NavigationTree,
  SearchField,
  Separator,
  Textarea,
} from "@pstdio/ui-core/components";
import {
  Panel,
  Workbench,
  WorkbenchScroll,
  WorkbenchScrollPanel,
  WorkbenchStatusBar,
  WorkbenchToolbar,
} from "@pstdio/ui-core/workbench";
import { Archive, ArrowUpRight, Feather, Inbox, PenLine, Reply, Send, Star, X } from "lucide-react";
import { useState } from "react";
import { pigeonThreads } from "./pigeon-data";

type Folder = "Inbox" | "Starred" | "Sent" | "Archive";
const folders = { Inbox, Starred: Star, Sent: Send, Archive };
const initial = pigeonThreads.map((t, i) => ({
  ...t,
  unread: i > 0 && !!t.unread,
  starred: !!t.starred,
  folder: "Inbox" as Folder,
  email: `${t.sender.toLowerCase().replaceAll(" ", ".")}@example.com`,
}));
type Letter = (typeof initial)[number];
const blank = { to: "", subject: "", body: "" };
const initials = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("");
const MailComposer = ({
  open,
  onOpenChange,
  draft,
  onDraftChange,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: typeof blank;
  onDraftChange: (draft: typeof blank) => void;
  onSend: () => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="studio-compose">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSend();
        }}
      >
        <div className="studio-row">
          <DialogTitle>New message</DialogTitle>
          <IconButton aria-label="Close composer" data-variant="ghost" onClick={() => onOpenChange(false)}>
            <X aria-hidden="true" />
          </IconButton>
        </div>
        <Field>
          <FieldLabel>To</FieldLabel>
          <Input
            autoFocus
            required
            type="email"
            placeholder="name@example.com"
            value={draft.to}
            onChange={(event) => onDraftChange({ ...draft, to: event.currentTarget.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Subject</FieldLabel>
          <Input
            required
            value={draft.subject}
            onChange={(event) => onDraftChange({ ...draft, subject: event.currentTarget.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Message</FieldLabel>
          <Textarea
            required
            rows={7}
            value={draft.body}
            onChange={(event) => onDraftChange({ ...draft, body: event.currentTarget.value })}
          />
        </Field>
        <Button type="submit" disabled={!draft.subject.trim() || !draft.body.trim()}>
          Send message <ArrowUpRight aria-hidden="true" />
        </Button>
      </form>
    </DialogContent>
  </Dialog>
);

export const PigeonApp = () => {
  const [letters, setLetters] = useState(initial);
  const [folder, setFolder] = useState<Folder>("Inbox");
  const [active, select] = useState(initial[0].id);
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(true);
  const [compose, setCompose] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [notice, setNotice] = useState("");
  const current = letters.find((t) => t.id === active);
  const inFolder = (t: Letter, f: Folder) => (f === "Starred" ? t.starred : t.folder === f);
  const filtered = letters.filter(
    (t) => inFolder(t, folder) && (t.sender + t.subject + t.preview).toLowerCase().includes(search.toLowerCase()),
  );
  const patch = (id: string, updates: Partial<Letter>) =>
    setLetters((list) => list.map((t) => (t.id === id ? { ...t, ...updates } : t)));
  const open = (id: string) => {
    select(id);
    patch(id, { unread: false });
    setVisible(true);
  };
  const go = (f: Folder) => {
    setFolder(f);
    setSearch("");
    const first = letters.find((t) => inFolder(t, f));
    select(first?.id ?? "");
    if (first?.unread) patch(first.id, { unread: false });
  };
  const send = () => {
    const letter = {
      id: crypto.randomUUID(),
      sender: "Ari Park",
      subject: draft.subject.trim(),
      preview: draft.body.trim(),
      body: draft.body.trim().split(/\n\s*\n/),
      time: "Now",
      unread: false,
      starred: false,
      folder: "Sent" as const,
      email: draft.to,
    };
    setLetters((list) => [letter, ...list]);
    setDraft(blank);
    setCompose(false);
    setFolder("Sent");
    setSearch("");
    select(letter.id);
    setVisible(true);
    setNotice("Message sent");
  };
  return (
    <>
      <Workbench
        label="Pigeon workbench"
        navigation={{
          label: "Mailboxes",
          size: 156,
          minSize: 124,
          maxSize: 230,
          content: (
            <Panel
              navigation
              aria-label="Mailboxes"
              header={
                <div className="mail-nav-header">
                  <WorkbenchToolbar>
                    <Feather aria-hidden="true" />
                    <h2>Pigeon</h2>
                  </WorkbenchToolbar>
                  <Button onClick={() => setCompose(true)}>
                    <PenLine aria-hidden="true" /> Compose
                  </Button>
                </div>
              }
            >
              <WorkbenchScroll label="Mailbox folders">
                <NavigationTree
                  flat
                  label="Mailboxes"
                  value={folder}
                  onSelect={(value) => go(value as Folder)}
                  items={(Object.keys(folders) as Folder[]).map((value) => {
                    const Icon = folders[value];
                    return {
                      value,
                      label: value,
                      icon: <Icon aria-hidden="true" />,
                      trailing: (
                        <Badge tone="outline">{letters.filter((letter) => inFolder(letter, value)).length}</Badge>
                      ),
                    };
                  })}
                />
              </WorkbenchScroll>
            </Panel>
          ),
        }}
        main={
          <WorkbenchScrollPanel
            label="Message list"
            header={
              <div className="mail-intro">
                <h1>{folder}</h1>
                <SearchField label="Search mail" value={search} onChange={setSearch} />
              </div>
            }
          >
            {filtered.map((t) => (
              <ListRowButton
                key={t.id}
                className="mail-thread"
                aria-label={`Open message: ${t.subject}`}
                aria-pressed={t.id === active}
                onClick={() => open(t.id)}
              >
                <Avatar aria-hidden="true">
                  <AvatarFallback>{initials(t.sender)}</AvatarFallback>
                </Avatar>
                <span className="mail-lines">
                  <span>
                    <strong>{t.sender}</strong>
                    <time>{t.time}</time>
                  </span>
                  <b>
                    {t.unread && <i />}
                    {t.subject}
                  </b>
                  <small>{t.preview}</small>
                </span>
              </ListRowButton>
            ))}
            {!filtered.length && <EmptyState>No messages in this view.</EmptyState>}
          </WorkbenchScrollPanel>
        }
        side={{
          label: "Side panel",
          size: 420,
          minSize: 250,
          visible,
          onVisibleChange: setVisible,
          content: (
            <WorkbenchScrollPanel label="Reading pane">
              {current ? (
                <article className="mail-letter">
                  <h1>{current.subject}</h1>
                  <div className="studio-row">
                    <Avatar aria-hidden="true">
                      <AvatarFallback>{initials(current.sender)}</AvatarFallback>
                    </Avatar>
                    <div>
                      <strong>{current.sender}</strong>
                      <small>
                        {current.folder === "Sent" ? `To ${current.email}` : "To Ari Park"} · {current.time}
                      </small>
                    </div>
                  </div>
                  <Separator />
                  {current.body.map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                  <footer>
                    <Button
                      data-variant="outline"
                      onClick={() => {
                        setDraft({
                          to: current.email,
                          subject: current.subject.startsWith("Re:") ? current.subject : `Re: ${current.subject}`,
                          body: "",
                        });
                        setCompose(true);
                      }}
                    >
                      <Reply size={14} /> Reply
                    </Button>
                    <IconButton
                      data-variant="ghost"
                      aria-label="Star message"
                      aria-pressed={current.starred}
                      onClick={() => patch(current.id, { starred: !current.starred })}
                    >
                      <Star aria-hidden="true" />
                    </IconButton>
                    {current.folder !== "Sent" && (
                      <IconButton
                        data-variant="ghost"
                        aria-label={current.folder === "Archive" ? "Restore to inbox" : "Archive message"}
                        onClick={() => {
                          patch(current.id, { folder: current.folder === "Archive" ? "Inbox" : "Archive" });
                          select(filtered.find((t) => t.id !== current.id)?.id ?? "");
                        }}
                      >
                        <Archive aria-hidden="true" />
                      </IconButton>
                    )}
                  </footer>
                </article>
              ) : (
                <EmptyState>Select a message to read it.</EmptyState>
              )}
            </WorkbenchScrollPanel>
          ),
        }}
        status={
          <WorkbenchStatusBar>
            <span role="status">
              {notice || `${letters.filter((t) => t.unread && t.folder === "Inbox").length} unread in Inbox`}
            </span>
          </WorkbenchStatusBar>
        }
      />
      <MailComposer open={compose} onOpenChange={setCompose} draft={draft} onDraftChange={setDraft} onSend={send} />
    </>
  );
};

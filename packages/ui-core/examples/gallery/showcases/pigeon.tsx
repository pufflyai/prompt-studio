import { Button, Dialog, DialogContent, DialogTitle, Input, PickerSearch, Textarea } from "@pstdio/ui-core/components";
import { Panel, Workbench } from "@pstdio/ui-core/workbench";
import { Archive, ArrowUpRight, Feather, Inbox, PenLine, Reply, Send, Star, X } from "lucide-react";
import { useState } from "react";
import { pigeonThreads } from "./pigeon-data";
import { NavItem, Pane, Tool } from "./studio";

type Folder = "Inbox" | "Starred" | "Sent" | "Archive";
const folders = { Inbox, Starred: Star, Sent: Send, Archive };
const initial = pigeonThreads.map((t, i) => ({
  ...t,
  unread: i > 0 && !!t.unread,
  starred: !!t.starred,
  folder: "Inbox" as Folder,
  email: `${t.sender.toLowerCase().replaceAll(" ", ".")}@example.com`,
  color: i % 4,
}));
type Letter = (typeof initial)[number];
const blank = { to: "", subject: "", body: "" };
const initials = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("");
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
      color: 2,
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
            <Panel navigation aria-label="Mailboxes">
              <div className="studio-nav mail-nav">
                <h2 className="studio-row">
                  <Feather /> Pigeon
                </h2>
                <Button className="mail-compose" onClick={() => setCompose(true)}>
                  <PenLine size={14} /> Compose
                </Button>
                <p className="studio-micro">Mailboxes</p>
                <div className="mail-folders">
                  {(Object.keys(folders) as Folder[]).map((f) => (
                    <NavItem
                      key={f}
                      icon={folders[f]}
                      active={folder === f}
                      count={letters.filter((l) => inFolder(l, f)).length}
                      onClick={() => go(f)}
                    >
                      {f}
                    </NavItem>
                  ))}
                </div>
              </div>
            </Panel>
          ),
        }}
        main={
          <Pane title="Message list">
            <div className="mail-intro">
              <h1>{folder}</h1>
              <PickerSearch label="Search mail" value={search} onChange={setSearch} />
            </div>
            {filtered.map((t) => (
              <button
                key={t.id}
                className="mail-thread"
                aria-label={`Open message: ${t.subject}`}
                aria-pressed={t.id === active}
                onClick={() => open(t.id)}
              >
                <span className="mail-avatar" data-tone={t.color}>
                  {initials(t.sender)}
                </span>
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
              </button>
            ))}
            {!filtered.length && <p className="studio-empty">No messages in this view.</p>}
          </Pane>
        }
        side={{
          label: "Side panel",
          size: 420,
          minSize: 250,
          visible,
          onVisibleChange: setVisible,
          content: (
            <Pane title="Reading pane">
              {current ? (
                <article className="mail-letter">
                  <h1>{current.subject}</h1>
                  <div className="studio-row">
                    <span className="mail-avatar" data-tone={current.color}>
                      {initials(current.sender)}
                    </span>
                    <div>
                      <strong>{current.sender}</strong>
                      <small>
                        {current.folder === "Sent" ? `To ${current.email}` : "To Ari Park"} · {current.time}
                      </small>
                    </div>
                  </div>
                  <hr className="studio-line" />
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
                    <Tool
                      icon={Star}
                      label="Star message"
                      pressed={current.starred}
                      onClick={() => patch(current.id, { starred: !current.starred })}
                    />
                    {current.folder !== "Sent" && (
                      <Tool
                        icon={Archive}
                        label={current.folder === "Archive" ? "Restore to inbox" : "Archive message"}
                        onClick={() => {
                          patch(current.id, { folder: current.folder === "Archive" ? "Inbox" : "Archive" });
                          select(filtered.find((t) => t.id !== current.id)?.id ?? "");
                        }}
                      />
                    )}
                  </footer>
                </article>
              ) : (
                <p className="studio-empty">Select a message to read it.</p>
              )}
            </Pane>
          ),
        }}
        status={
          <span className="mail-status" role="status">
            {notice || `${letters.filter((t) => t.unread && t.folder === "Inbox").length} unread in Inbox`}
          </span>
        }
      />
      <Dialog open={compose} onOpenChange={setCompose}>
        <DialogContent className="studio-compose">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <div className="studio-row">
              <DialogTitle>New message</DialogTitle>
              <Tool icon={X} label="Close composer" onClick={() => setCompose(false)} />
            </div>
            <label htmlFor="mail-to">
              To
              <Input
                id="mail-to"
                autoFocus
                required
                type="email"
                placeholder="name@example.com"
                value={draft.to}
                onChange={(e) => setDraft({ ...draft, to: e.target.value })}
              />
            </label>
            <label htmlFor="mail-subject">
              Subject
              <Input
                id="mail-subject"
                required
                value={draft.subject}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
              />
            </label>
            <label htmlFor="mail-message">
              Message
              <Textarea
                id="mail-message"
                required
                rows={7}
                value={draft.body}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              />
            </label>
            <Button type="submit" disabled={!draft.subject.trim() || !draft.body.trim()}>
              Send message <ArrowUpRight size={14} />
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

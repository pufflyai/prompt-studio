import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { DocumentParticipants } from "@pstdio/ui";
import { LazyMarkdownEditor } from "@pstdio/ui/rich-text";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Textarea as SdkTextarea } from "@ui-sdk/react/textarea";
import { useEffect, useState } from "react";
import * as Y from "yjs";
import { Spinner } from "../../../shared/components/spinner";

const initial = "# Build together\n\n- [ ] Review the next step\n- [x] Write the plan";
const modes = [
  "Editing",
  "Saving",
  "Reconnecting",
  "Restoring editing",
  "Draft recovery",
  "Draft waiting",
  "Read only",
  "Close blocked",
  "Retired source",
  "Projection failed",
] as const;
type Mode = (typeof modes)[number];
const messages: Partial<Record<Mode, string>> = {
  "Restoring editing": "Finishing your text…",
  "Draft recovery": "Your draft is kept here.",
  "Draft waiting": "Your draft is kept here.",
  "Read only": "This document is read only.",
  "Close blocked": "Finish or cancel your text draft before closing.",
  "Retired source": "This source was removed. Your unsaved text is still available here.",
  "Projection failed": "Your text is saved. Its file could not be updated.",
};
/** A local design fixture. No project data, host connection or persistence is used. */
export const SharedTextEditors = () => {
  const [mode, setMode] = useState<Mode>("Editing");
  const [document] = useState(() => {
    const document = new Y.Doc();
    document.getText("content").insert(0, initial);
    return document;
  });
  const [content, setContent] = useState(initial);
  const [draft] = useState(() => new Y.Doc());
  useEffect(() => {
    const changed = () => setContent(document.getText("content").toString());
    document.on("update", changed);
    return () => {
      document.off("update", changed);
      document.destroy();
      draft.destroy();
    };
  }, [document, draft]);
  const [closed, setClosed] = useState(false);
  const recovering = mode === "Draft recovery" || mode === "Draft waiting";
  const preview = recovering ? draft : document;
  const editable = mode !== "Read only" && mode !== "Retired source" && mode !== "Restoring editing" && !recovering;
  const message = messages[mode];
  const select = (next: Mode) => {
    if (next === "Draft recovery" || next === "Draft waiting") {
      const text = draft.getText("content");
      draft.transact(() => {
        text.delete(0, text.length);
        text.insert(0, `${document.getText("content").toString()}\n\nUnsent draft…`);
      });
    }
    setMode(next);
    setClosed(false);
  };
  const retry = () => {
    if (recovering) {
      const text = document.getText("content");
      document.transact(() => {
        text.delete(0, text.length);
        text.insert(0, draft.getText("content").toString());
      });
    }
    setMode("Editing");
  };
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
      <div style={{ display: "flex", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        {modes.map((value) => (
          <SdkButton
            key={value}
            onClick={() => select(value)}
            data-size="xs"
            data-variant={mode === value ? "subtle" : "ghost"}
          >
            {value}
          </SdkButton>
        ))}
      </div>
      <div className="dashboard-row" style={{ justifyContent: "space-between", gap: "var(--pstdio-space-xl)" }}>
        <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
          Notes / Build together
        </p>
        <DocumentParticipants
          label="Other editors"
          participants={
            closed
              ? []
              : [
                  { id: "alex", label: "Alex", color: "blue" },
                  { id: "sam", label: "Sam", color: "purple" },
                ]
          }
        />
        <SdkButton
          data-size="xs"
          data-variant="ghost"
          onClick={() => {
            if (
              !(
                [
                  "Close blocked",
                  "Reconnecting",
                  "Saving",
                  "Restoring editing",
                  "Draft recovery",
                  "Draft waiting",
                ] as Mode[]
              ).includes(mode)
            )
              setClosed(true);
          }}
        >
          {closed ? "Closed" : "Close tab"}
        </SdkButton>
      </div>
      {closed ? (
        <SdkButton data-size="xs" onClick={() => setClosed(false)} style={{ alignSelf: "start" }}>
          Reopen document
        </SdkButton>
      ) : (
        <div style={{ display: "flex", gap: "var(--pstdio-space-xl)", alignItems: "stretch" }}>
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", flex: "1", minWidth: 0 }}>
            <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              Markdown
            </p>
            <div style={{ height: "32rem", backgroundColor: "var(--ui-background)" }}>
              <LazyMarkdownEditor defaultState="" collaboration={{ document: preview }} isEditable={editable} />
            </div>
            {message && (
              <EditorNotice
                key={mode}
                mode={mode}
                message={message}
                retry={retry}
                discard={() => setMode("Read only")}
              />
            )}
          </div>
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", flex: "1", minWidth: 0 }}>
            <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              Installed text editor
            </p>
            <SdkTextarea
              aria-label="Installed editor source"
              value={recovering ? draft.getText("content").toString() : content}
              readOnly={!editable}
              onChange={(event) =>
                document.transact(() => {
                  const text = document.getText("content");
                  text.delete(0, text.length);
                  text.insert(0, event.target.value);
                })
              }
              style={{
                fontFamily: "var(--ui-font-mono)",
                fontSize: "var(--ui-font-size)",
                height: "32rem",
              }}
            />
            {message && (
              <EditorNotice
                key={mode}
                mode={mode}
                message={message}
                retry={retry}
                discard={() => setMode("Read only")}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
const EditorNotice = (props: { mode: Mode; message: string; retry: () => void; discard: () => void }) => {
  const { mode, message, retry, discard } = props;
  const [discardError, setDiscardError] = useState(false);
  const recovering = mode === "Draft recovery" || mode === "Draft waiting";
  return (
    <div
      className="dashboard-document-notice"
      style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
          {mode === "Restoring editing" && (
            <Spinner aria-label={mode} style={{ fontSize: 12, color: "var(--ui-muted-foreground)" }} />
          )}
          <p className="dashboard-label-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            {message}
          </p>
        </div>
        {(mode === "Reconnecting" || mode === "Projection failed" || recovering) && (
          <div style={{ display: "flex", gap: "var(--pstdio-space-md)" }}>
            {recovering && (
              <SdkButton
                data-size="xs"
                data-variant="ghost"
                onClick={() => {
                  if (mode === "Draft waiting") setDiscardError(true);
                  else discard();
                }}
              >
                Discard draft
              </SdkButton>
            )}
            <SdkButton data-size="xs" data-variant="subtle" onClick={retry}>
              Retry
            </SdkButton>
          </div>
        )}
        {mode === "Close blocked" && (
          <SdkButton data-size="xs" data-variant="subtle" onClick={retry}>
            Keep editing
          </SdkButton>
        )}
      </div>
      {discardError && (
        <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--pstdio-fg-error)" }}>
          Wait for this save before discarding the draft.
        </p>
      )}
    </div>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/File editor/Public text sessions",
  component: SharedTextEditors,
  fullscreen: true,
  description:
    "Native and installed text presentations share admission, close guards, silent persistence and friendly presence. Synthetic design state only; no host or project data is changed.",
} satisfies CanvasMeta<typeof SharedTextEditors>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const LifecycleAndRecovery: Story = {
  id: "pstdio-workbench-file-editor-public-text-sessions--lifecycle-and-recovery",
};

import "@pstdio/ui/style.css";
import { createWebviewClient, defineExtensionView, type TextEditingSession } from "@pstdio/sdk/extensions";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import * as Y from "yjs";
import { replaceText } from "./text-input";

const Editor = (props: { session: TextEditingSession }) => {
  const { session } = props;
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [failure, setFailure] = useState("");
  return (
    <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-md)" }}>
      <p style={{ color: "var(--ui-muted-foreground)" }}>Installed text editor</p>

      <textarea
        aria-label="Installed editor source"
        value={snapshot.text.toString()}
        readOnly={!snapshot.editable || snapshot.closing}
        style={{ fontFamily: "var(--ui-font-mono)", minHeight: "var(--pstdio-row-height)" }}
        onChange={(event) => {
          try {
            session.transact((text) => replaceText(text, event.target.value));
            void session.project().catch((error) => setFailure(String(error)));
          } catch (error) {
            setFailure(String(error));
          }
        }}
      />
      {(snapshot.error || failure) && (
        <p role="alert" style={{ color: "var(--ui-destructive)" }}>
          {snapshot.error?.message ?? failure}
        </p>
      )}
    </div>
  );
};

export default defineExtensionView({
  render({ mount, host }) {
    const client = createWebviewClient(host);
    const root = createRoot(mount);
    let disposed = false;
    let session: TextEditingSession | undefined;
    const start = async () => {
      const grant = await client.editing.text.current();
      // A source ref is local to this publisher. It cannot reach the other publisher's private source.
      try {
        const unexpected = await client.editing.text.open({ sourceId: "private-body", params: {} });
        await unexpected.close();
        throw new Error("An unselected source was admitted");
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error)) throw error;
        mount.dataset.unselectedSource = String(error.code);
      }
      session = await client.editing.text.open(grant ? { grant } : { sourceId: "own", params: {} });
      if (disposed) {
        await session.close();
        return;
      }
      const text = session.getSnapshot().text;
      if (!(text instanceof Y.Text) || !(text.doc instanceof Y.Doc)) throw new Error("Yjs runtimes differ");
      mount.dataset.publicYjs = "compatible";
      mount.dataset.selectedSource = String(!!grant);
      root.render(<Editor session={session} />);
    };
    void start().catch((error) => {
      if (!disposed) mount.textContent = error instanceof Error ? error.message : String(error);
    });
    return () => {
      disposed = true;
      root.unmount();
      void session?.close().catch(() => {});
    };
  },
});

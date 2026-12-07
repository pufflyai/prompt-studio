import "@ui-sdk/core/web.css";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type WebviewHostProps,
} from "@pstdio/sdk/extensions";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { createNote } from "./panel-view";

const NoteView = (props: { context: ExtensionViewRenderContext<WebviewHostProps> }) => {
  const { context } = props;
  const { resource } = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get);
  const [client] = useState(() => createWebviewClient<{ "create-note": typeof createNote }>(context.host));
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const create = async () => {
    try {
      await client.commands["create-note"]({ title });
    } catch (error) {
      setError(String(error));
    }
  };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        padding: "calc(var(--ui-spacing) * 4)",
        gap: "calc(var(--ui-spacing) * 3)",
      }}
    >
      <h2 style={{ fontSize: "calc(var(--ui-font-size) * 1.125)", fontWeight: 600 }}>
        {resource?.label ?? "New note"}
      </h2>
      {resource?.type !== "note" && (
        <>
          <Input aria-label="Note title" value={title} onChange={(event) => setTitle(event.target.value)} />
          <Button data-size="sm" onClick={() => void create()}>
            Save note
          </Button>
        </>
      )}
      {resource?.type === "note" && (
        <Button
          data-size="sm"
          onClick={() =>
            void context.host.call("navigation.open", {
              target: {
                kind: "page",
                page: { kind: "page", id: "note" },
                resource,
              },
            })
          }
        >
          Open note
        </Button>
      )}
      {error && (
        <p role="alert" style={{ color: "var(--ui-destructive)" }}>
          {error}
        </p>
      )}
    </div>
  );
};
export default defineExtensionView<WebviewHostProps>({
  render(context) {
    const root = createRoot(context.mount);
    root.render(<NoteView context={context} />);
    return () => root.unmount();
  },
});

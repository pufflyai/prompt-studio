import "@pstdio/ui/style.css";
import "./letter-fixture.css";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type WebviewHostProps,
} from "@pstdio/sdk/extensions";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { letterPage, letterResource } from "./panel-view-contracts";
import type { completeLetter, deleteLetter } from "./panel-views";

const LetterReader = (props: { context: ExtensionViewRenderContext<WebviewHostProps> }) => {
  const { context } = props;
  const { resource, projectId } = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get);
  const [client] = useState(() =>
    createWebviewClient<{ "complete-letter": typeof completeLetter; "delete-letter": typeof deleteLetter }>(
      context.host,
    ),
  );
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const run = (operation: () => Promise<unknown>) => void operation().catch((error) => setError(String(error)));
  return (
    <div className="letter-fixture-view">
      <h2>{resource?.label ?? "New letter"}</h2>
      <p>Viewing {resource?.id ?? "landing"}</p>
      <textarea aria-label="Letter draft" value={draft} onChange={(event) => setDraft(event.target.value)} />
      {(["A", "B"] as const).map((id) => (
        <button
          type="button"
          key={id}
          onClick={() =>
            run(() =>
              context.host.call("navigation.open", {
                target: {
                  kind: "viewer",
                  operation: "switch",
                  from: resource,
                  resource: letterResource(id, projectId),
                  ...(!resource ? { page: letterPage } : {}),
                },
              }),
            )
          }
        >
          Switch to {id}
        </button>
      ))}
      <button type="button" onClick={() => run(() => client.commands["complete-letter"]({ delay: 0 }))}>
        Save letter
      </button>
      <button type="button" onClick={() => run(() => client.commands["complete-letter"]({ delay: 1500 }))}>
        Save letter slowly
      </button>
      {resource && (
        <button type="button" onClick={() => run(() => client.commands["delete-letter"]())}>
          Delete letter
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
};
export default defineExtensionView<WebviewHostProps>({
  render(context) {
    const root = createRoot(context.mount);
    root.render(<LetterReader context={context} />);
    return () => root.unmount();
  },
});

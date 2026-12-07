import "@pstdio/ui/style.css";
import "./letter-fixture.css";
import { defineExtensionView, type WebviewHostProps } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { letterPage, letterResource } from "./panel-view-contracts";

const MenuDraft = () => {
  const [value, setValue] = useState("");
  return <input aria-label="Letter menu draft" value={value} onChange={(event) => setValue(event.target.value)} />;
};
export default defineExtensionView<WebviewHostProps>({
  render(context) {
    const root = createRoot(context.mount);
    root.render(
      <div className="letter-fixture-view">
        <h2>Letter browser</h2>
        <MenuDraft />
        {(["A", "B"] as const).map((id) => (
          <button
            type="button"
            key={id}
            onClick={() =>
              void context.host.call("navigation.open", {
                target: {
                  kind: "page",
                  page: letterPage,
                  resource: letterResource(id, context.propsStore.get().projectId),
                  open: "pin",
                },
              })
            }
          >
            Open {id} in Main
          </button>
        ))}
      </div>,
    );
    return () => root.unmount();
  },
});

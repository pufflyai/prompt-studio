import { createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";

export default defineExtensionView({
  render({ mount, host, propsStore }) {
    const output = document.createElement("output");
    output.setAttribute("aria-label", "Counter updates");
    output.textContent = "Waiting";
    mount.append(output);
    const observe = (props: object) => {
      if ("lastCommand" in props && props.lastCommand != null) output.dataset.receivedCommand = "true";
    };
    observe(propsStore.get());
    const unsubscribe = propsStore.subscribe(observe);
    const unsubscribeEvents = createWebviewClient<Record<never, never>>(host).events.subscribe(
      { kind: "event", extensionId: "test.webview-host", id: "changed" },
      () => {
        output.textContent = "Changed";
      },
    );
    return () => {
      unsubscribe();
      unsubscribeEvents();
      mount.replaceChildren();
    };
  },
});

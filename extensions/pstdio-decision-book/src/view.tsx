import "@pstdio/ui/style.css";
import { defineExtensionView, type ExtensionViewRenderContext, type WebviewHostProps } from "@pstdio/sdk/extensions";
import { ChakraProvider, installPrismGlobal, psTheme, ThemePreferenceProvider } from "@pstdio/ui";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { makeClient } from "./client";
import type { DecisionView } from "./decisions";

function View(props: {
  tab?: BookTab;
  BookApp: typeof import("./app").BookApp;
  context: ExtensionViewRenderContext<WebviewHostProps>;
}) {
  const { BookApp, context } = props;
  const hostProps = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get, context.propsStore.get);
  const [client] = useState(() => makeClient(context.host));
  return (
    <ChakraProvider value={psTheme}>
      <ThemePreferenceProvider initialPreference={hostProps.themePreference}>
        <BookApp client={client} hostProps={hostProps} tab={props.tab} />
      </ThemePreferenceProvider>
    </ChakraProvider>
  );
}
export type BookTab = DecisionView | "Guidelines";
export const bookView = (tab?: BookTab) =>
  defineExtensionView({
    async render(context) {
      // The rich text editor registers languages while its module loads.
      await installPrismGlobal();
      const { BookApp } = await import("./app");
      const root = createRoot(context.mount);
      root.render(<View tab={tab} BookApp={BookApp} context={context} />);
      return () => root.unmount();
    },
  });

export default bookView();

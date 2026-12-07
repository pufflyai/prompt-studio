import "@pstdio/ui/style.css";
import { Button, Flex, Spinner, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type ResourceRef,
  viewDataEvents,
} from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, FileIconThemePreferenceProvider, psTheme } from "@pstdio/ui";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./browser";
import { SkillMenu } from "./skill-menu";

interface HostProps {
  projectId: string;
  resource?: ResourceRef;
}
const SkillContent = (props: { context: ExtensionViewRenderContext<HostProps>; name?: string }) => {
  const { context, name } = props;
  const [client] = useState(() => createWebviewClient<typeof commands>(context.host));
  useWebviewScope(client.queries);
  const visible = useWebviewVisibility();
  const selectedPath = useSyncExternalStore(client.page.subscribe, () => client.page.params().file);
  const query = useWebviewCommandQuery(
    client.commands.read.query(name ? { name } : {}, {
      events: [viewDataEvents.extensionCatalogChanged, viewDataEvents.resourcesChanged],
    }),
    visible,
  );
  if (query.error)
    return (
      <div
        style={{
          display: "flex",
          padding: "var(--pstdio-space-xl)",
          gap: "var(--pstdio-space-xl)",
          alignItems: "center",
        }}
      >
        <Text role="alert">{String(query.error)}</Text>
        <Button onClick={() => query.refresh()}>{context.t("actions.retry", "Retry")}</Button>
      </div>
    );
  if (query.data === null)
    return (
      <p style={{ padding: "var(--pstdio-space-xl)", color: "var(--ui-muted-foreground)" }}>
        {context.t("skills.empty", "No skills available.")}
      </p>
    );
  if (query.data === undefined)
    return (
      <Flex p="md" role="status">
        <Spinner />
      </Flex>
    );
  return <SkillMenu skill={query.data} path={selectedPath} navigation={client.navigation} t={context.t} />;
};
const App = (props: { context: ExtensionViewRenderContext<HostProps> }) => {
  const { context } = props;
  const hostProps = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get);
  return (
    <SkillContent
      key={`${hostProps.projectId}:${hostProps.resource?.id ?? ""}`}
      context={context}
      name={hostProps.resource?.id}
    />
  );
};
export default defineExtensionView<HostProps>({
  render(context) {
    const root = createRoot(context.mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <FileIconThemePreferenceProvider>
          <div
            style={{
              height: "100dvh",
              minHeight: 0,
              minWidth: 0,
              overflow: "hidden",
              backgroundColor: "var(--ui-background)",
              color: "var(--ui-foreground)",
            }}
          >
            <App context={context} />
          </div>
        </FileIconThemePreferenceProvider>
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});

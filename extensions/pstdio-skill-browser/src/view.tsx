import "./skill-browser.css";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type ResourceRef,
  viewDataEvents,
} from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Button } from "@ui-sdk/react/button";
import { LoaderCircle } from "lucide-react";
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
      <div className="skill-browser-error">
        <p role="alert">{String(query.error)}</p>
        <Button data-variant="ghost" data-size="sm" onClick={() => query.refresh()}>
          {context.t("actions.retry", "Retry")}
        </Button>
      </div>
    );
  if (query.data === null)
    return <p className="skill-browser-empty">{context.t("skills.empty", "No skills available.")}</p>;
  if (query.data === undefined)
    return (
      <div className="skill-browser-loading" role="status" aria-label={context.t("skills.loading", "Loading skills")}>
        <LoaderCircle className="skill-browser-spinner" size={16} aria-hidden />
      </div>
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
      <div className="skill-browser">
        <App context={context} />
      </div>,
    );
    return () => root.unmount();
  },
});

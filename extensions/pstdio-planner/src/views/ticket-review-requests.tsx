import "@pstdio/ui/style.css";
import {
  createWebviewClient,
  createWebviewQueryClient,
  defineExtensionView,
  type GuestHost,
  type PropsStore,
  type ResourceRef,
} from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { ScrollArea } from "@pstdio/ui";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { PlannerGuestTheme } from "../planner-guest-theme";
import { RequestWindowControls } from "../timeline/view/request-window";
import { RequestsPanel } from "../timeline/view/requests-panel";
import { PlannerReadError } from "./planner-read-error";
import {
  type TicketRequestsClient,
  type TicketRequestsCommands,
  useTicketRequests,
} from "./use-ticket-review-requests";
import "./planner-view.css";

interface HostProps {
  resource?: ResourceRef;
}

function TicketRequests(props: { client: TicketRequestsClient; resource: ResourceRef }) {
  const { client, resource } = props;
  const { value, error, retry, answer, openChat, offset, setOffset } = useTicketRequests(client, resource);
  return (
    <ScrollArea style={{ height: "100%" }}>
      <div className="planner-ticket-requests">
        <PlannerReadError error={error} retry={retry} />
        <h2>{resource.label ?? resource.shorthand}</h2>
        {value ? (
          <RequestsPanel
            row={{ requests: value.requests, requestErrors: value.errors }}
            onAnswer={answer}
            onOpenChat={openChat}
          />
        ) : null}
        {!value && !error ? <p>Loading requests…</p> : null}
        <RequestWindowControls result={value} offset={offset} move={setOffset} loading={!value} />
      </div>
    </ScrollArea>
  );
}

function TicketRequestsRoot(props: { host: GuestHost; propsStore: PropsStore<HostProps> }) {
  const { host, propsStore } = props;
  const [client] = useState(() => createWebviewClient<TicketRequestsCommands>(host));
  const scope = useWebviewScope(client.queries);
  const { resource } = useSyncExternalStore(propsStore.subscribe, propsStore.get);
  if (!resource) return <p style={{ padding: "var(--pstdio-space-xl)" }}>Open a ticket to read its requests.</p>;
  return (
    <TicketRequests key={JSON.stringify([scope, resource.type, resource.id])} client={client} resource={resource} />
  );
}

export default defineExtensionView<HostProps>({
  render({ mount, host, propsStore }) {
    const root = createRoot(mount);
    root.render(
      <PlannerGuestTheme>
        <TicketRequestsRoot host={host} propsStore={propsStore} />
      </PlannerGuestTheme>,
    );
    return () => {
      root.unmount();
      createWebviewQueryClient(host).dispose();
    };
  },
});

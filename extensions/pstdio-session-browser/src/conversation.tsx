import { accountEvents, type ControlValueMap, defineView, l10n, viewDataEvents } from "@pstdio/sdk/extensions";
import { Action, Chat, Include, Live, Panel, Tree } from "@pstdio/sdk/extensions/components";
import { act } from "./actions";
import { askAgent } from "./ask-agent";
import { connectionRefresh } from "./controls";
import { listSessionLinks } from "./linked-resources";
import { newInViewer, switchConversation } from "./navigation";
import { composerControls, readSnapshot } from "./snapshot";
import { watch } from "./watch";

export const links = defineView({
  id: "linked-resources",
  title: l10n("links.related", "Related resources"),
  icon: "link",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        body={listSessionLinks}
        refreshEvents={[
          viewDataEvents.resourceAnchorsChanged,
          viewDataEvents.resourcesChanged,
          viewDataEvents.sessionsChanged,
          viewDataEvents.workspacesChanged,
        ]}
      />
    ),
  },
});

export const conversation = defineView({
  id: "conversation",
  title: l10n("conversation.title", "Session"),
  icon: "message-circle",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Chat
          draftKey="draft"
          browserDraft={{}}
          initial={{
            messages: [],
            readOnly: true,
            nativeLinks: true,
            operations: [connectionRefresh],
            nativeHarnessAccount: { controlId: "harness" },
            controls: composerControls,
          }}
          refreshEvents={[viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged, accountEvents.changed]}
          query={(ctx, { renderer, values }) =>
            readSnapshot(ctx, renderer.resource, values as ControlValueMap | undefined)
          }
          stream={watch.ref}
          onAction={act}
        />
        <Action subject="selection" command={askAgent.ref} icon="sparkles" />
        {/* The composer of a new session has no use for these, so it keeps the height of their row. */}
        <Live>
          {(_ctx, { renderer }) =>
            renderer.resource?.type === "session" && (
              <>
                <Action id="new-session" command={newInViewer.ref} icon="message-circle" />
                <Action id="switch-session" command={switchConversation.ref} icon="search" />
              </>
            )
          }
        </Live>
        <Panel id="session.resources" side="right">
          <Include view={links} />
        </Panel>
      </>
    ),
  },
});

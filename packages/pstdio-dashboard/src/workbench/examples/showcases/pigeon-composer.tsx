import { Stack } from "@chakra-ui/react";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { Textarea as SdkTextarea } from "@ui-sdk/react/textarea";
import type { WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { pigeonStore } from "./pigeon-state";
import { useShowcaseStore } from "./showcase-store";

export const PigeonComposer = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const state = useShowcaseStore(pigeonStore);
  const close = () => input.workbench.overlays.closeOverlay(input.instance.instanceId);
  return (
    <Stack
      w={{ base: "calc(100vw - 2rem)", md: "xl" }}
      maxH="80dvh"
      bg="bg.panel"
      borderRadius="xl"
      overflow="hidden"
      boxShadow="2xl"
      gap="0"
    >
      <div
        className="dashboard-row"
        style={{
          gap: "var(--ui-spacing)",
          paddingInline: "var(--pstdio-space-xl)",
          paddingBlock: "var(--pstdio-space-lg)",
          backgroundColor: "var(--ui-muted)",
          justifyContent: "space-between",
        }}
      >
        <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
          New message
        </p>
        <SdkButton aria-label="Close composer" data-size="xs" data-variant="ghost" onClick={close}>
          <WorkbenchIcon name="X" />
        </SdkButton>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}>
        <SdkInput
          aria-label="To"
          placeholder="To"
          value={state.draft.to}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, to: event.target.value } })}
          style={{ borderInline: "none", borderTop: "none", borderRadius: 0 }}
        />
        <SdkInput
          aria-label="Subject"
          placeholder="Subject"
          value={state.draft.subject}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, subject: event.target.value } })}
          style={{ borderInline: "none", borderTop: "none", borderRadius: 0 }}
        />
        <SdkTextarea
          aria-label="Message body"
          placeholder="Write a message"
          value={state.draft.body}
          onChange={(event) => pigeonStore.setState({ draft: { ...state.draft, body: event.target.value } })}
          style={{ minHeight: "calc(var(--ui-spacing) * 48)", border: "0", resize: "none" }}
        />
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
          <SdkButton onClick={close}>
            <WorkbenchIcon name="Send" />
            Send
          </SdkButton>
          <SdkButton
            aria-label="Discard draft"
            data-variant="ghost"
            onClick={() => {
              pigeonStore.setState({ draft: { to: "", subject: "", body: "" } });
              close();
            }}
            style={{ color: "var(--ui-destructive)" }}
          >
            <WorkbenchIcon name="Trash2" />
          </SdkButton>
        </div>
      </div>
    </Stack>
  );
};

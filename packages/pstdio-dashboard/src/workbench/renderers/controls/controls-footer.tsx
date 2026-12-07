import { Flex } from "@chakra-ui/react";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { BusyButton } from "../../../shared/components/busy-button";
import type { RegisteredControlsRendererContribution } from "../../model";

export interface ControlsFooterProps {
  visible?: boolean;
  contribution: RegisteredControlsRendererContribution;
  pending: boolean;
  submit: (reset: boolean) => Promise<void>;
  dialog?: boolean;
  onClose?: () => void;
}
export const ControlsFooter = (props: ControlsFooterProps) => {
  if (props.dialog)
    return (
      <Dialog.Footer>
        <div className="dashboard-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
          {props.visible && (props.contribution.reset || props.contribution.apply) ? (
            <SdkButton
              data-size="sm"
              data-variant="ghost"
              disabled={props.pending}
              onClick={() => void props.submit(true)}
            >
              Reset
            </SdkButton>
          ) : null}
          {props.onClose ? (
            <SdkButton data-size="sm" data-variant="ghost" disabled={props.pending} onClick={props.onClose}>
              Cancel
            </SdkButton>
          ) : null}
          {props.visible && props.contribution.apply ? (
            <BusyButton
              onClick={() => void props.submit(false)}
              data-size="sm"
              data-variant="solid"
              busy={props.pending}
            >
              Apply
            </BusyButton>
          ) : null}
        </div>
      </Dialog.Footer>
    );
  return props.visible ? (
    <Flex borderTopWidth="1px" borderColor="border.muted" pl="sm" pr="4xl" py="xs" gap="xs" justifyContent="flex-end">
      {props.contribution.reset || props.contribution.apply ? (
        <SdkButton data-size="xs" data-variant="ghost" disabled={props.pending} onClick={() => void props.submit(true)}>
          Reset
        </SdkButton>
      ) : null}
      {props.contribution.apply ? (
        <SdkButton
          data-size="xs"
          data-variant="subtle"
          disabled={props.pending}
          onClick={() => void props.submit(false)}
        >
          Apply
        </SdkButton>
      ) : null}
    </Flex>
  ) : null;
};

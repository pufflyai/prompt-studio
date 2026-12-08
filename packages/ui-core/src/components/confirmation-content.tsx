/** @jsxImportSource @emotion/react */
import {
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { type ReactNode, useState } from "react";
import { Alert } from "./feedback";
import { row, stack } from "./layout";

interface ConfirmationActionsProps {
  confirmLabel: string;
  cancelLabel?: string;
  disabled?: boolean;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
}

const ConfirmationActions = ({
  confirmLabel,
  cancelLabel = "Cancel",
  disabled,
  destructive,
  onConfirm,
}: ConfirmationActionsProps) => {
  const [error, setError] = useState<string>();
  return (
    <>
      {error && (
        <Alert role="alert" tone="error">
          {error}
        </Alert>
      )}
      <div css={[row, { justifyContent: "end", flexWrap: "wrap" }]}>
        <AlertDialogClose>{cancelLabel}</AlertDialogClose>
        <AlertDialogClose
          value="confirm"
          disabled={disabled}
          data-variant={destructive ? "destructive" : "solid"}
          action={async () => {
            setError(undefined);
            try {
              await onConfirm();
            } catch (reason) {
              setError(reason instanceof Error && reason.message ? reason.message : "The action failed. Try again.");
              throw reason;
            }
          }}
        >
          {confirmLabel}
        </AlertDialogClose>
      </div>
    </>
  );
};

export interface ConfirmationContentProps extends ConfirmationActionsProps {
  title: string;
  description: string;
  children?: ReactNode;
}

export const ConfirmationContent = ({ title, description, children, ...actions }: ConfirmationContentProps) => (
  <AlertDialogContent css={stack}>
    <AlertDialogTitle>{title}</AlertDialogTitle>
    <AlertDialogDescription>{description}</AlertDialogDescription>
    {children}
    <ConfirmationActions {...actions} />
  </AlertDialogContent>
);

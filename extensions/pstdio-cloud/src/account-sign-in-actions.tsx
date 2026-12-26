import { Box, CloseButton, Stack } from "@chakra-ui/react";
import type { AccountSignInProvider, AccountStatus } from "@pstdio/sdk/extensions";
import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { GoogleIcon, MicrosoftIcon } from "./sign-in-provider-icons";

export type CloudProvider = AccountSignInProvider | "github";
interface AccountSignInActionsProps {
  providers?: readonly CloudProvider[];
  pending: boolean;
  busy?: boolean;
  disabled?: boolean;
  signIn(provider: CloudProvider): void;
  cancel(): void;
}

export const AccountSignInActions = (props: AccountSignInActionsProps) => {
  const { providers = ["google", "microsoft"], pending, busy, disabled: unavailable, signIn, cancel } = props;
  const { t } = useCloudContext();
  const [open, setOpen] = useState(false);
  const disabled = unavailable || busy;
  const container = useRef<HTMLDivElement>(null);
  // Choosing a provider disables the trigger the dialog returns focus to; move focus to the next enabled control.
  const recoverFocus = useRef(false);
  useEffect(() => {
    if (!recoverFocus.current) return;
    const target = container.current?.querySelector<HTMLButtonElement>(":scope > button:not(:disabled)");
    if (!target) return;
    recoverFocus.current = false;
    const active = target.ownerDocument.activeElement;
    if (!active || active === target.ownerDocument.body) target.focus();
  });
  const choose = (provider: CloudProvider) => {
    recoverFocus.current = true;
    setOpen(false);
    signIn(provider);
  };
  if (pending) {
    return (
      <Box ref={container} display="contents">
        <Button size="sm" variant="outline" disabled={disabled} onClick={cancel}>
          {t("account.cancelLogin", "Cancel sign-in")}
        </Button>
      </Box>
    );
  }
  return (
    <Box ref={container} display="contents">
      <Dialog.Root open={open} onOpenChange={({ open }) => setOpen(open)} size="sm" placement="center">
        <Dialog.Trigger asChild>
          <Button size="sm" variant="outline" disabled={disabled}>
            {t("account.signIn", "Sign in")}
          </Button>
        </Dialog.Trigger>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>{t("account.signIn", "Sign in")}</Dialog.Title>
                <Dialog.CloseTrigger asChild>
                  <CloseButton size="sm" aria-label={t("account.closeSignIn", "Close sign-in")} />
                </Dialog.CloseTrigger>
              </Dialog.Header>
              <Dialog.Body>
                <Stack gap="sm">
                  {providers.includes("google") && (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      justifyContent="start"
                      onClick={() => choose("google")}
                    >
                      <GoogleIcon />
                      {t("account.signInGoogle", "Sign in with Google")}
                    </Button>
                  )}
                  {providers.includes("microsoft") && (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      justifyContent="start"
                      onClick={() => choose("microsoft")}
                    >
                      <MicrosoftIcon />
                      {t("account.signInMicrosoft", "Sign in with Microsoft")}
                    </Button>
                  )}
                  {providers.includes("github") && (
                    <Button
                      variant="outline"
                      disabled={disabled}
                      justifyContent="start"
                      onClick={() => choose("github")}
                    >
                      {t("account.signInGitHub", "Sign in with GitHub")}
                    </Button>
                  )}
                  {!providers.length && (
                    <CloudError
                      inline
                      message={t(
                        "account.noProviders",
                        "Could not load sign-in options. Check the Cloud deployment and try again.",
                      )}
                    />
                  )}
                </Stack>
              </Dialog.Body>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </Box>
  );
};

export const AccountSignInNotice = (props: { attempt?: AccountStatus["loginAttempt"]; actionError?: string }) => {
  const { attempt, actionError } = props;
  const { t } = useCloudContext();
  if (actionError) return <CloudError key="action" inline message={actionError} />;
  if (attempt?.status !== "failed") return null;
  let message = t("account.loginFailed", "Sign-in did not complete. Sign in to try again.");
  if (attempt.error === "provider-unavailable")
    message = t("account.providerUnavailable", "This Cloud service has not enabled that sign-in provider.");
  if (attempt.error === "provider-denied")
    message = t("account.providerDenied", "Sign-in was declined. Check your provider’s consent policy and retry.");
  return <CloudError key={attempt.id} inline message={message} />;
};

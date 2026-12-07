import { Button, Stack } from "@chakra-ui/react";
import { CopyButton, EmptyState, LogoLoader } from "@pstdio/ui";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import type { HarnessAuthenticationPrompt, HarnessAuthenticationQuestion } from "pstdio-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";

type BrowserPrompt = Extract<HarnessAuthenticationPrompt, { type: "browser" }>;
interface HarnessBrowserProgressProps {
  name: string;
  action: "login" | "logout";
  prompt?: BrowserPrompt;
  question?: HarnessAuthenticationQuestion;
  message?: string;
  onReply?(value: string): void;
  onCancel(): void;
}
const AccountQuestion = (props: { question: HarnessAuthenticationQuestion; onReply(value: string): void }) => {
  const { question, onReply } = props;
  const { t } = useTranslation("projects");
  const [value, setValue] = useState(
    question.type === "select" ? (question.initial ?? question.options[0]?.id ?? "") : "",
  );
  return (
    <Stack asChild gap="sm" w="full">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onReply(value);
          setValue("");
        }}
      >
        {question.type === "select" ? (
          <SelectionInput
            id="account-choice"
            name={question.title}
            description=""
            defaultValue={value}
            options={question.options.map((option) => ({
              id: option.id,
              name: option.label,
              description: option.description,
            }))}
            onChange={(_, next) => setValue(String(next))}
            hideLabel
            searchable
            fullWidth
          />
        ) : (
          <SdkInput
            aria-label={question.title}
            placeholder={question.placeholder}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            type={question.secret ? "password" : "text"}
            autoComplete="off"
            autoFocus
            data-size="sm"
          />
        )}
        <SdkButton type="submit" data-size="sm" data-variant="outline" disabled={!value}>
          {t("harnessAccount.continue")}
        </SdkButton>
      </form>
    </Stack>
  );
};
export const HarnessBrowserProgress = (props: HarnessBrowserProgressProps) => {
  const { name, action, prompt, question, message, onReply, onCancel } = props;
  const { t } = useTranslation("projects");
  const pending = prompt ? t("harnessAccount.waiting") : t("harnessAccount.starting");
  const instructions = prompt?.code ? t("harnessAccount.deviceInstructions") : pending;
  return (
    <EmptyState
      title={
        question?.title ?? t(action === "login" ? "harnessAccount.loginTitle" : "harnessAccount.logoutTitle", { name })
      }
      description={question ? undefined : (message ?? prompt?.message ?? instructions)}
      icon={question ? undefined : <LogoLoader />}
    >
      <div
        className="dashboard-stack"
        style={{
          gap: "var(--pstdio-space-lg)",
          alignItems: "center",
          width: "100%",
          maxWidth: "var(--pstdio-space-lg)",
        }}
      >
        {prompt?.code ? (
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
            <code>{prompt.code}</code>
            <CopyButton text={prompt.code} />
          </div>
        ) : null}
        {prompt ? (
          <Button asChild size="sm" variant="outline">
            <a href={prompt.url} target="_blank" rel="noopener noreferrer">
              {t("harnessAccount.openPage")}
            </a>
          </Button>
        ) : null}
        {question && onReply ? (
          <AccountQuestion key={JSON.stringify(question)} question={question} onReply={onReply} />
        ) : null}
        <SdkButton data-size="sm" data-variant="ghost" onClick={onCancel}>
          {t("harnessAccount.cancel")}
        </SdkButton>
      </div>
    </EmptyState>
  );
};

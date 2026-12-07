import type { AutomationTokenRecord } from "@pstdio/sdk/api";
import { AlertMessage, SettingsContentSkeleton } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useActionError } from "@/shared/components/use-action-error";
import { BusyButton } from "../../../shared/components/busy-button";
import { classifyApiWrite } from "../../../workbench/model/registries/mutations/operation-failures";
import { useMachineTokens } from "../data/use-automation-tokens";

interface MachineTokensPanelViewProps {
  tokens: AutomationTokenRecord[];
  issuedToken: string | null;
  name: string;
  scopes: string;
  expiresInDays: string;
  loading?: boolean;
  issuing?: boolean;
  unresolvedIssue?: boolean;
  revoking?: boolean;
  onNameChange: (value: string) => void;
  onScopesChange: (value: string) => void;
  onExpiresInDaysChange: (value: string) => void;
  onIssue: () => void;
  onRevoke: (tokenId: string) => void;
  onCopy: () => void;
}

export const MachineTokensPanelView = (props: MachineTokensPanelViewProps) => {
  const {
    tokens,
    issuedToken,
    name,
    scopes,
    expiresInDays,
    loading,
    issuing,
    unresolvedIssue,
    revoking,
    onNameChange,
    onScopesChange,
    onExpiresInDaysChange,
    onIssue,
    onRevoke,
    onCopy,
  } = props;
  const { t } = useTranslation("projects");
  const validExpiry = Number.isInteger(Number(expiresInDays)) && Number(expiresInDays) > 0;
  const canIssue = Boolean(name.trim() && scopes.trim() && validExpiry);

  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      {issuedToken && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "var(--pstdio-space-lg)",
            borderWidth: "1px",
            borderStyle: "solid",
            borderColor: "var(--pstdio-fg-success)",
            borderRadius: "var(--ui-radius)",
            padding: "var(--pstdio-space-xl)",
          }}
        >
          <div className="dashboard-stack" style={{ gap: 0 }}>
            <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
              {t("projectSettings.machineTokens.issuedTitle")}
            </p>
            <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              {t("projectSettings.machineTokens.issuedDescription")}
            </p>
          </div>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
            <SdkInput value={issuedToken} readOnly style={{ fontFamily: "var(--ui-font-mono)" }} />
            <SdkButton data-size="sm" data-variant="outline" onClick={onCopy}>
              {t("projectSettings.machineTokens.copy")}
            </SdkButton>
          </div>
        </div>
      )}

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
          {t("projectSettings.machineTokens.issueTitle")}
        </p>
        {unresolvedIssue && (
          <AlertMessage compact status="warning" title="Token issuance could not be confirmed.">
            Review active tokens. The request is available in System activity.
          </AlertMessage>
        )}
        <ParamEditor
          fullWidth
          readOnly={issuing}
          params={[
            {
              id: "name",
              name: t("projectSettings.machineTokens.name"),
              type: "text",
              singleLine: true,
              defaultValue: name,
            },
            {
              id: "scopes",
              name: t("projectSettings.machineTokens.scopes"),
              description: t("projectSettings.machineTokens.scopesHint"),
              type: "text",
              defaultValue: scopes,
            },
            {
              id: "expiry",
              name: t("projectSettings.machineTokens.expiry"),
              type: "text",
              singleLine: true,
              defaultValue: expiresInDays,
            },
          ]}
          onChange={(id, value) => {
            if (id === "name") onNameChange(String(value));
            if (id === "scopes") onScopesChange(String(value));
            if (id === "expiry") onExpiresInDaysChange(String(value));
          }}
        />
        <BusyButton
          disabled={!canIssue || unresolvedIssue}
          onClick={onIssue}
          data-size="sm"
          busy={issuing}
          style={{ alignSelf: "start" }}
        >
          {t("projectSettings.machineTokens.issue")}
        </BusyButton>
      </div>

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {t("projectSettings.machineTokens.activeTitle")}
        </p>
        {revoking && (
          <p role="status" className="dashboard-label-small" style={{ fontWeight: 400 }}>
            Revoking machine token…
          </p>
        )}
        {loading ? <SettingsContentSkeleton /> : null}
        {!loading && !revoking && tokens.length === 0 ? (
          <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            {t("projectSettings.machineTokens.empty")}
          </p>
        ) : null}
        {!loading &&
          tokens.map((token) => (
            <div
              key={token.id}
              className="dashboard-row"
              style={{
                gap: "var(--pstdio-space-xl)",
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: "var(--pstdio-border-subtle)",
                borderRadius: "var(--ui-radius)",
                padding: "var(--pstdio-space-xl)",
              }}
            >
              <div className="dashboard-stack" style={{ gap: 0, flex: "1", minWidth: 0 }}>
                <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
                  {token.name}
                </p>
                <p
                  className="dashboard-mono-caption"
                  style={{
                    color: "var(--ui-muted-foreground)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {token.tokenPrefix} · {token.commandScopes.join(", ")}
                </p>
                <p className="dashboard-label-caption" style={{ color: "var(--pstdio-fg-disabled)" }}>
                  {t("projectSettings.machineTokens.expires", {
                    date: new Date(token.expiresAt).toLocaleString(),
                  })}
                </p>
              </div>
              <SdkButton data-size="xs" data-variant="destructive" onClick={() => onRevoke(token.id)}>
                {t("projectSettings.machineTokens.revoke")}
              </SdkButton>
            </div>
          ))}
      </div>
    </div>
  );
};

export const MachineTokensPanel = ({ projectId }: { projectId?: string }) => {
  const tokens = useMachineTokens(projectId ?? "");
  return projectId ? <MachineTokensForm key={tokens.formKey} {...tokens} /> : null;
};

const MachineTokensForm = (props: ReturnType<typeof useMachineTokens>) => {
  const { tokens, issue, revoke, presentation } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const { draft, revokingIds } = presentation;
  const [name, setName] = useState(draft?.name ?? "");
  const [scopes, setScopes] = useState(draft?.commandScopes.join("\n") ?? "");
  const [expiresInDays, setExpiresInDays] = useState(
    draft?.expiresInSeconds ? String(draft.expiresInSeconds / 86_400) : "30",
  );
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  const handleIssue = () => {
    clearError();
    issue.mutate(
      {
        name,
        commandScopes: scopes
          .split(/\r?\n/)
          .map((scope) => scope.trim())
          .filter(Boolean),
        expiresInSeconds: Number(expiresInDays) * 24 * 60 * 60,
      },
      {
        onSuccess: (result) => {
          setIssuedToken(result.token);
          setName("");
          setScopes("");
        },
        onError: (error) => {
          if (classifyApiWrite(error) === "unknown") return;
          showError({
            title: t("projectSettings.machineTokens.issueFailed"),
            description: error.message,
          });
        },
      },
    );
  };

  return (
    <>
      {errorNotice}
      <MachineTokensPanelView
        tokens={tokens.data?.tokens.filter((token) => !token.revokedAt && !revokingIds.has(token.id)) ?? []}
        issuedToken={issuedToken}
        name={name}
        scopes={scopes}
        expiresInDays={expiresInDays}
        loading={tokens.isLoading}
        issuing={presentation.issuing}
        unresolvedIssue={presentation.unresolved}
        revoking={presentation.revoking}
        onNameChange={setName}
        onScopesChange={setScopes}
        onExpiresInDaysChange={setExpiresInDays}
        onIssue={handleIssue}
        onRevoke={(tokenId) => {
          clearError();
          revoke.mutate(tokenId, { onError: (error) => showError({ title: error.message }) });
        }}
        onCopy={() => {
          if (issuedToken) void navigator.clipboard.writeText(issuedToken);
        }}
      />
    </>
  );
};

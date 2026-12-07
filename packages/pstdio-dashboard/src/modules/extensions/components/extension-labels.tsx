import type { ExtensionAuthor } from "@pstdio/sdk/api";
import { Badge } from "@pstdio/ui-core/components";
import { Blocks, Building2, Folder, Folders, UserRound } from "lucide-react";
import { createElement } from "react";
import { useTranslation } from "react-i18next";

export const ExtensionAuthorBadge = ({ author }: { author?: ExtensionAuthor }) => {
  const { t } = useTranslation("projects");
  if (!author) return null;
  const firstParty = author.kind === "publisher" && author.publisher === "pstdio";
  let label = t("projectSettings.extensionsPanel.author.me");
  let icon = UserRound;
  if (author.kind === "publisher") {
    label = firstParty ? t("projectSettings.extensionsPanel.author.promptStudio") : author.publisher;
    icon = firstParty ? Blocks : Building2;
  }
  const middle = Math.max(0, label.length - 12);
  return (
    <Badge data-extension-author={author.kind === "self" ? "me" : `publisher:${author.publisher}`} shape="pill">
      {createElement(icon, { "aria-hidden": true, style: { width: 12, height: 12, flexShrink: 0 } })}
      <span title={label} style={{ display: "flex", minWidth: 0 }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label.slice(0, middle)}
        </span>
        <span style={{ flexShrink: "0" }}>{label.slice(middle)}</span>
      </span>
    </Badge>
  );
};

export const ExtensionScopeBadge = ({ scope }: { scope: "repo" | "global" }) => {
  const { t } = useTranslation("projects");
  return (
    <Badge data-extension-scope={scope} shape="pill">
      {createElement(scope === "repo" ? Folder : Folders, {
        "aria-hidden": true,
        style: { width: 12, height: 12, flexShrink: 0 },
      })}
      {t(`projectSettings.extensionsPanel.scope.${scope}`)}
    </Badge>
  );
};

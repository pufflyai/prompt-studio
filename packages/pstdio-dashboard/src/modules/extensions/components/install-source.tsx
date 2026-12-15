import { HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import type { DirectReview } from "@/shared/extensions/direct-install";
import { ExtensionScopeBadge } from "./extension-labels";

interface SourceSummaryProps {
  review: { target: DirectReview["target"]; source: DirectReview["source"] | { kind: "catalog" } };
  refLabel?: string;
}
export const SourceSummary = ({ review, refLabel }: SourceSummaryProps) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.install" });
  const { target, source } = review;
  const { existing } = target;
  const edits = {
    present: t("edited", "Local edits will be lost"),
    none: t("unedited", "No local edits"),
    unknown: t("unknown", "Local edits could not be checked and may be lost"),
  };
  return (
    <Stack gap="md" overflowWrap="anywhere">
      <Stack gap="2xs">
        <Text textStyle="label/M/medium">
          {target.displayName ?? target.id}
          {target.version && ` · v${target.version}`}
        </Text>
        <HStack flexWrap="wrap">
          <Text color="fg.muted">{target.id}</Text>
          <ExtensionScopeBadge scope={target.scope === "repo" ? "repo" : "global"} />
        </HStack>
        <Text>
          {target.project} · {target.host}
        </Text>
        {target.extensionPack && (
          <Text>{t("includes", "Includes {{members}}", { members: target.extensionPack.join(", ") })}</Text>
        )}
      </Stack>
      {source.kind === "github" && (
        <Stack gap="2xs">
          <Text>GitHub · {source.url}</Text>
          <Text>
            {source.candidate.path === "." ? t("root", "Repository root") : source.candidate.path}
            {refLabel?.toLowerCase() !== source.commit && ` · ${refLabel}`}
          </Text>
          <Text textStyle="label/XS" fontFamily="mono">
            {source.commit}
          </Text>
        </Stack>
      )}
      {source.kind === "host-folder" && (
        <Text>
          {source.link ? t("link", "Linked folder") : t("folder", "Folder")} · {source.path}
        </Text>
      )}
      {source.kind === "upload" && (
        <Text>
          {t("upload", "Folder from this device")} · {source.name}
        </Text>
      )}
      {existing?.switchOnly && (
        <AlertMessage status="warning" title={t("switchWarning", "This project will switch to the new copy")}>
          <Text>
            {existing.id}
            {existing.version && ` · v${existing.version}`} · {existing.source}
          </Text>
          <Text>{t("retained", "The current copy and its local changes will stay on disk.")}</Text>
        </AlertMessage>
      )}
      {existing && !existing.switchOnly && (
        <AlertMessage status="warning" title={t("replaceWarning", "This replaces the installed copy")}>
          <Text>
            {existing.id}
            {existing.version && ` · v${existing.version}`} · {existing.source}
          </Text>
          <Text>{existing.affectedProjects.join(", ")}</Text>
          {existing.otherAffectedProjectCount > 0 && (
            <Text>
              {t("other", "Other projects affected · {{number}}", { number: existing.otherAffectedProjectCount })}
            </Text>
          )}
          <Text>{edits[existing.localEdits]}</Text>
          {existing.activeSource && (
            <Text>
              {t("switchActive", "This project will stop using {{source}}. That copy will stay on disk.", {
                source: existing.activeSource,
              })}
            </Text>
          )}
        </AlertMessage>
      )}
      {source.kind === "catalog" ? (
        <Text>PSX</Text>
      ) : (
        <AlertMessage status="warning" title={t("warningTitle", "Only install code you trust")}>
          {t(
            "warning",
            "This extension and its dependencies can run code on the host. PSX has not verified this copy.",
          )}
        </AlertMessage>
      )}
    </Stack>
  );
};

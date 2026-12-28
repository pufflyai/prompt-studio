import { Button, HStack, Icon, Popover, Portal, Stack, Text } from "@chakra-ui/react";
import type { ExtensionDiagnostic, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { CopyButton, ScrollArea } from "@pstdio/ui";
import { ArrowUpCircle, CircleAlert, TriangleAlert } from "lucide-react";
import type { AgentInfo } from "pst-api-contracts";
import { useTranslation } from "react-i18next";
import { loadErrorClipboardText, loadErrorField } from "./extension-load-error";

export interface ExtensionHealthPopoverProps {
  extension: ProjectExtensionInstance;
  diagnostics: ExtensionDiagnostic[];
  unavailableHarnesses?: AgentInfo[];
  upgrading?: boolean;
  onUpgrade?: () => void;
}

export const ExtensionHealthPopover = (props: ExtensionHealthPopoverProps) => {
  const { extension, diagnostics, unavailableHarnesses = [], upgrading, onUpgrade } = props;
  const { t, i18n } = useTranslation("projects");

  // Red is reserved for a real load failure; a loaded extension's diagnostics are
  // surfaced as issues, whatever their severity.
  const failed = extension.status === "error";
  const issues = diagnostics.filter((diagnostic) => diagnostic.severity !== "info");
  const count = issues.length + unavailableHarnesses.length + (failed ? 1 : 0);
  const errorCode = loadErrorField(extension.lastError, "code");
  const errorTitle =
    errorCode === "extension_manifest_unsupported_api_version"
      ? t("projectSettings.extensionsPanel.health.incompatibleVersions")
      : errorCode;

  if (count === 0) return null;

  // tabIndex keeps a long message scrollable from the keyboard, because the popover's Tab order
  // skips a viewport without one. A failure has actions, and the first one takes initial focus.
  const messageViewportProps = {
    minH: "0",
    flex: "1",
    tabIndex: 0,
    "data-no-autofocus": failed ? "" : undefined,
  };

  const palette = failed ? "fg.error" : "fg.warning";

  return (
    <Popover.Root positioning={{ placement: "bottom-end" }}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="2xs"
          color={palette}
          gap="2xs"
          data-testid="extension-health-trigger"
          aria-label={t("projectSettings.extensionsPanel.health.triggerAriaLabel", { name: extension.displayName })}
        >
          <Icon boxSize="3.5">{failed ? <CircleAlert /> : <TriangleAlert />}</Icon>
          <Text textStyle="label/XS" fontFamily="mono">
            {count}
          </Text>
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            width="320px"
            maxH="min(24rem, var(--available-height))"
            overflow="hidden"
            data-testid="extension-health-popover"
          >
            <Popover.Body padding="0" display="flex" minH="0">
              <Stack gap="0" flex="1" minW="0" minH="0">
                <HStack
                  paddingX="md"
                  paddingY="sm"
                  borderBottomWidth="1px"
                  borderColor="border.subtle"
                  gap="xs"
                  flexShrink="0"
                >
                  <Icon boxSize="3.5" color={palette}>
                    {failed ? <CircleAlert /> : <TriangleAlert />}
                  </Icon>
                  <Text textStyle="label/S/medium">
                    {failed
                      ? t("projectSettings.extensionsPanel.health.failedToLoad")
                      : t("projectSettings.extensionsPanel.health.issues", { count })}
                  </Text>
                  {extension.lastLoadedAt && (
                    <Text textStyle="label/XS" color="fg.subtle" marginLeft="auto">
                      {t("projectSettings.extensionsPanel.health.lastLoaded", {
                        time: new Date(extension.lastLoadedAt).toLocaleTimeString(i18n.resolvedLanguage),
                      })}
                    </Text>
                  )}
                </HStack>

                <ScrollArea minH="0" viewportProps={messageViewportProps}>
                  <Stack paddingX="md" paddingY="sm" gap="2xs">
                    {failed && (
                      <>
                        {errorTitle && (
                          <Text textStyle="label/XS" fontFamily="mono" color="fg.error">
                            {errorTitle}
                          </Text>
                        )}
                        <Text textStyle="label/XS" color="fg.muted" whiteSpace="pre-wrap" overflowWrap="anywhere">
                          {loadErrorField(extension.lastError, "message") ??
                            t("projectSettings.extensionsPanel.health.unknownError")}
                        </Text>
                      </>
                    )}
                    {issues.slice(0, 4).map((diagnostic, index) => (
                      <Text
                        key={`${diagnostic.code}-${index}`}
                        textStyle="label/XS"
                        color="fg.muted"
                        whiteSpace="pre-wrap"
                        overflowWrap="anywhere"
                      >
                        {diagnostic.code}: {diagnostic.message}
                      </Text>
                    ))}
                    {unavailableHarnesses.map((harness) => (
                      <Stack key={harness.id} gap="0" minW="0">
                        <Text textStyle="label/XS" color="fg.muted" wordBreak="break-word">
                          {harness.name} is unavailable
                        </Text>
                        {harness.availability.reason && (
                          <Text textStyle="label/XS" color="fg.muted" whiteSpace="pre-wrap" wordBreak="break-word">
                            {harness.availability.reason}
                          </Text>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                </ScrollArea>

                {failed && (
                  <HStack
                    paddingX="md"
                    paddingY="sm"
                    borderTopWidth="1px"
                    borderColor="border.subtle"
                    gap="xs"
                    flexShrink="0"
                  >
                    {extension.canUpgrade && onUpgrade && (
                      <Button
                        variant="primary"
                        size="2xs"
                        onClick={onUpgrade}
                        loading={upgrading}
                        data-testid="extension-health-upgrade"
                      >
                        <ArrowUpCircle size={12} />
                        {t("projectSettings.extensionsPanel.upgrade.action")}
                      </Button>
                    )}
                    <CopyButton
                      size="2xs"
                      text={() => loadErrorClipboardText(extension.lastError)}
                      label={t("projectSettings.extensionsPanel.health.copyError")}
                      data-testid="extension-copy-error"
                    />
                  </HStack>
                )}
              </Stack>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};

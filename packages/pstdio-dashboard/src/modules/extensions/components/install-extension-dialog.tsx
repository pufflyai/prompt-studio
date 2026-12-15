import { Button, Dialog, Field, HStack, Input, Portal, Stack, Text } from "@chakra-ui/react";
import { PstdioApiError } from "@pstdio/sdk/client";
import { AlertMessage, LoadingState, ScrollArea } from "@pstdio/ui";
import { type GitHubInspection, inspectGitHubSchema } from "pstdio-api-contracts";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import {
  type Candidate,
  type DirectReview,
  type DirectSource,
  inspectSource,
} from "@/shared/extensions/direct-install";
import { chooseDeviceFolder } from "@/shared/extensions/read-dropped-folder";
import { SourceSummary } from "./install-source";

interface Props {
  projectId: string;
  initial: DirectSource | "repo";
  trigger: () => HTMLButtonElement | null;
  close: () => void;
  install: (review: DirectReview) => Promise<void>;
}
type FieldIssue = { field: "url" | "ref" | "path"; message: string; ambiguous?: boolean };
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const inspectionIssue = (error: unknown) => {
  const reason = message(error);
  if (
    error instanceof PstdioApiError &&
    (error.code === "ambiguous_ref" || error.code === "github_ref" || error.code === "github_changed")
  )
    return { field: "ref", message: reason, ambiguous: error.code === "ambiguous_ref" } satisfies FieldIssue;
  if (error instanceof PstdioApiError && (error.status === 413 || error.status === 422))
    return { field: "path", message: reason } satisfies FieldIssue;
  return { field: "url", message: reason } satisfies FieldIssue;
};

export const InstallExtensionDialog = (props: Props) => {
  const { projectId, initial, trigger, close, install } = props;
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.install" });
  const [open, setOpen] = useState(true);
  const [repo, setRepo] = useState("");
  const [ref, setRef] = useState("");
  const [path, setPath] = useState("");
  const [issue, setIssue] = useState<FieldIssue>();
  const [searching, setSearching] = useState(false);
  const search = useRef<AbortController | null>(null);
  const [result, setResult] = useState<GitHubInspection>();
  const [selected, setSelected] = useState(initial === "repo" ? undefined : initial);
  const [review, setReview] = useState<DirectReview>();
  const [error, setError] = useState<string>();
  const [installing, setInstalling] = useState(false);
  const refLabel = ref.trim() || t("defaultBranch", "Default branch");
  const existing = review?.target.existing;
  const choosing = !!result && !selected;
  const editing = !selected && !result;

  useEffect(() => () => search.current?.abort(), []);
  useEffect(() => {
    if (!selected || !open) return;
    const controller = new AbortController();
    const { signal } = controller;
    inspectSource(projectId, selected, signal).then(
      (value) => {
        if (!signal.aborted) setReview(value);
      },
      (failure) => {
        if (!signal.aborted) setError(message(failure));
      },
    );
    return () => controller.abort();
  }, [selected, projectId, open]);

  const choose = (inspection: GitHubInspection, candidate: Candidate) => {
    const { url, commit } = inspection;
    setSelected({ kind: "github", url, commit, candidate });
  };
  const invalidInput = (field: PropertyKey | undefined) => {
    if (field === "path") setIssue({ field, message: t("pathError", "Use a relative folder inside the repository.") });
    else if (field === "ref") setIssue({ field, message: t("refError", "Use a branch, tag or full commit.") });
    else
      setIssue({
        field: "url",
        message: t("urlError", "Enter a GitHub repository URL such as https://github.com/acme/tools."),
      });
  };
  const inspect = async (kind: "branch" | "tag" | "auto") => {
    const input = inspectGitHubSchema.safeParse({
      url: repo.trim(),
      ref: ref.trim() ? { kind, value: ref.trim() } : undefined,
      path: path.trim() || undefined,
    });
    if (!input.success) return invalidInput(input.error.issues[0]?.path[0]);
    const controller = new AbortController();
    search.current = controller;
    setIssue(undefined);
    setSearching(true);
    try {
      const found = await getApiClient().extensions.inspectGitHub(projectId, input.data, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const [candidate] = found.candidates;
      if (!candidate) {
        setIssue({
          field: "path",
          message: t("empty", "No extensions found. Check the repository and revision or choose a folder."),
        });
        return;
      }
      if (found.candidates.length === 1 && !candidate.incompatibleReason) choose(found, candidate);
      else setResult(found);
    } catch (error) {
      if (controller.signal.aborted) return;
      setIssue(inspectionIssue(error));
    } finally {
      setSearching(false);
    }
  };
  const cancel = () => {
    if (installing) return;
    search.current?.abort();
    setOpen(false);
  };
  const back = () => {
    setError(undefined);
    setReview(undefined);
    if (selected) setSelected(undefined);
    else setResult(undefined);
  };
  const retry = () => {
    const inspectAgain = (source: DirectSource) => {
      setError(undefined);
      setSelected(source);
    };
    if (selected?.kind === "upload") chooseDeviceFolder(inspectAgain);
    else if (selected) inspectAgain({ ...selected });
  };
  const approve = async () => {
    if (!review || installing) return;
    setInstalling(true);
    try {
      await install(review);
      setOpen(false);
    } catch (failure) {
      setReview(undefined);
      if (
        review.source.kind === "github" &&
        failure instanceof PstdioApiError &&
        ["github_changed", "github_ref", "github_unavailable"].includes(failure.code ?? "")
      ) {
        setSelected(undefined);
        setResult(undefined);
        setIssue(inspectionIssue(failure));
      } else setError(message(failure));
    } finally {
      setInstalling(false);
    }
  };
  const approvalLabel = () => {
    if (existing?.switchOnly) return t("trustSwitch", "Trust and switch");
    return existing ? t("trustReplace", "Trust and replace") : t("trust", "Trust and install");
  };
  const title = () => {
    if (editing) return t("github", "Install from GitHub");
    if (choosing) return t("choose", "Choose an extension");
    if (existing?.switchOnly) return t("switch", "Switch extension source?");
    return existing ? t("replace", "Replace extension?") : t("review", "Review installation");
  };
  return (
    <Dialog.Root
      open={open}
      onExitComplete={close}
      onOpenChange={({ open }) => !open && cancel()}
      placement="center"
      scrollBehavior="inside"
      finalFocusEl={trigger}
      closeOnInteractOutside={false}
      closeOnEscape={!installing}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title aria-live="polite">{title()}</Dialog.Title>
            </Dialog.Header>
            <ScrollArea minH="0" viewportProps={{ minH: "0", flex: "1" }}>
              <Dialog.Body>
                {editing && (
                  <Stack gap="md">
                    <Field.Root invalid={issue?.field === "url"}>
                      <Field.Label>{t("repo", "Repository URL")}</Field.Label>
                      <Input
                        value={repo}
                        disabled={searching}
                        autoComplete="off"
                        placeholder="https://github.com/acme/tools"
                        onChange={(event) => {
                          setRepo(event.target.value);
                          setIssue(undefined);
                        }}
                      />
                      <Field.ErrorText>{issue?.message}</Field.ErrorText>
                    </Field.Root>
                    <Field.Root invalid={issue?.field === "ref"}>
                      <Field.Label>{t("ref", "Branch, tag or commit")}</Field.Label>
                      <Input
                        value={ref}
                        disabled={searching}
                        placeholder={t("defaultBranch", "Default branch")}
                        onChange={(event) => {
                          setRef(event.target.value);
                          setIssue(undefined);
                        }}
                      />
                      <Field.ErrorText>{issue?.message}</Field.ErrorText>
                      {issue?.ambiguous && (
                        <HStack>
                          <Button onClick={() => void inspect("branch")}>{t("branch", "Branch")}</Button>
                          <Button onClick={() => void inspect("tag")}>{t("tag", "Tag")}</Button>
                        </HStack>
                      )}
                    </Field.Root>
                    <Field.Root invalid={issue?.field === "path"}>
                      <Field.Label>{t("path", "Extension folder")}</Field.Label>
                      <Input
                        value={path}
                        disabled={searching}
                        placeholder={t("search", "Search the whole repository")}
                        onChange={(event) => {
                          setPath(event.target.value);
                          setIssue(undefined);
                        }}
                      />
                      <Field.ErrorText>{issue?.message}</Field.ErrorText>
                    </Field.Root>
                  </Stack>
                )}
                {choosing && (
                  <Stack gap="sm" overflowWrap="anywhere">
                    <Text color="fg.muted">
                      {result.url} · {refLabel}
                    </Text>
                    {result.candidates.map((item) => (
                      <Button
                        key={item.path}
                        variant="outline"
                        disabled={!!item.incompatibleReason}
                        h="auto"
                        py="sm"
                        whiteSpace="normal"
                        onClick={() => choose(result, item)}
                      >
                        <Stack as="span" gap="2xs" minW="0">
                          <Text as="span">
                            {item.displayName} · v{item.version}
                          </Text>
                          <Text as="span" color="fg.muted">
                            {item.id}
                          </Text>
                          <Text as="span" color="fg.muted">
                            {item.path}
                          </Text>
                          {item.incompatibleReason && <Text as="span">{item.incompatibleReason}</Text>}
                        </Stack>
                      </Button>
                    ))}
                  </Stack>
                )}
                {selected && !review && !error && <LoadingState />}
                {review && <SourceSummary review={review} refLabel={refLabel} />}
                {error && (
                  <AlertMessage status="error" title={t("failure", "Check the source and retry")}>
                    {error}
                  </AlertMessage>
                )}
              </Dialog.Body>
            </ScrollArea>
            <Dialog.Footer flexWrap="wrap">
              {initial === "repo" && !editing && (
                <Button variant="ghost" disabled={installing} onClick={back}>
                  {t("back", "Back")}
                </Button>
              )}
              <Button variant="outline" disabled={installing} onClick={cancel}>
                {t("cancel", "Cancel")}
              </Button>
              {editing && !issue?.ambiguous && (
                <Button loading={searching} onClick={() => void inspect("auto")}>
                  {t("find", "Find extensions")}
                </Button>
              )}
              {error && <Button onClick={retry}>{t("retry", "Retry")}</Button>}
              {review && (
                <Button loading={installing} onClick={() => void approve()}>
                  {approvalLabel()}
                </Button>
              )}
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};

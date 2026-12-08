import { Button, Dialog, Field, HStack, Input, Spinner, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useState } from "react";
import { FolderPicker } from "@/shared/filesystem/folder-picker";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { CloudProjectDeletionAction } from "./cloud-project-deletion";
import { LocalProjectRemoval } from "./local-project-removal";
import { useCloudProjectChoice } from "./use-cloud-project-choice";
import { projectFolderName } from "./use-cloud-project-folder";

export const CloudProjectChoice = ({ input }: { input: WorkbenchPanelRenderInput }) => {
  const {
    id,
    name,
    entry,
    receipt,
    account,
    login,
    scope,
    deleting,
    downloading,
    canDownload,
    downloadPending,
    downloadBlocking,
    sync,
    refresh,
    setDeletionScope,
    back,
    backButton,
    failure,
    showProgress,
    showDownload,
    showFolder,
    folder,
    setFolder,
    needsFolder,
    openInFolder,
    openingInFolder,
    canOpenInFolder,
    preparingFolder,
    invalidated,
    requestDownload,
    checkDownload,
    discardDownload,
  } = useCloudProjectChoice(input);

  if (invalidated) return null;

  return (
    <Stack gap="md" p="md">
      <Text as="h2" textStyle="heading/M">
        {name}
      </Text>
      {showProgress && (
        <HStack role="status">
          <Spinner size="sm" />
          <Text>{preparingFolder || sync.data?.offlineReady ? "Preparing project folder" : "Downloading project"}</Text>
        </HStack>
      )}
      {showFolder && <CloudProjectFolderField folder={folder} name={name} onChange={setFolder} />}
      {!downloading && entry?.presence === "cloud-only" && <Text>Cloud only</Text>}
      {entry?.presence === "removing" && <Text>Local removal needs attention.</Text>}
      {entry && !entry.online && <Text color="fg.muted">Connect to Cloud to download or delete this project.</Text>}
      {failure && (
        <AlertMessage status="error" compact role="alert">
          {failure}
        </AlertMessage>
      )}
      <HStack gap="sm" justify="space-between" align="start" flexWrap="wrap">
        <Stack gap="sm">
          {entry?.presence === "removing" && (
            <LocalProjectRemoval
              id={id}
              name={name}
              account={account}
              login={login}
              pending
              onRemoved={() => void refresh()}
            />
          )}
          {(deleting || receipt || entry?.presence === "cloud-only") && (
            <CloudProjectDeletionAction
              id={id}
              name={name}
              account={account}
              login={login}
              receipt={receipt}
              canDelete={Boolean(entry?.actions.deleteCloud && !downloadBlocking)}
              cloudOnly
              key={scope}
              onSubmitted={() => setDeletionScope(scope)}
              onCompleted={back}
            />
          )}
        </Stack>
        <HStack gap="sm">
          <Button ref={backButton} variant="ghost" size="sm" onClick={back}>
            Back
          </Button>
          {checkDownload ? (
            <Button size="sm" variant="outline" onClick={() => void checkDownload()}>
              Check download
            </Button>
          ) : null}
          {discardDownload ? (
            <Button size="sm" variant="destructive" onClick={discardDownload}>
              Discard attempt
            </Button>
          ) : null}
          {showDownload && (
            <Button size="sm" disabled={!canDownload} loading={downloadPending} onClick={requestDownload}>
              {failure ? "Retry" : "Download"}
            </Button>
          )}
          {needsFolder && (
            <Button size="sm" disabled={!canOpenInFolder} loading={openingInFolder} onClick={openInFolder}>
              Open
            </Button>
          )}
        </HStack>
      </HStack>
    </Stack>
  );
};

/** Where the project's files go on this device. Prompt Studio creates the folder. */
export const CloudProjectFolderField = (props: {
  folder: string;
  name: string;
  disabled?: boolean;
  onChange: (folder: string) => void;
}) => {
  const { folder, name, disabled, onChange } = props;
  const [browsing, setBrowsing] = useState(false);
  return (
    <Field.Root>
      <Field.Label>Project folder</Field.Label>
      <HStack gap="xs" w="full">
        <Input size="sm" value={folder} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => setBrowsing(true)}>
          Browse
        </Button>
      </HStack>
      <Field.HelperText>
        A new folder for the project's files. The project's git remote is cloned there, or it starts empty.
      </Field.HelperText>
      <Dialog.Root
        open={browsing}
        onOpenChange={(event) => {
          if (!event.open) setBrowsing(false);
        }}
        closeOnInteractOutside={false}
        lazyMount
        unmountOnExit
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <FolderPicker
              onClose={() => setBrowsing(false)}
              onSelect={async (path) => {
                setBrowsing(false);
                // Browsing picks where the new folder goes; the folder keeps its name.
                const kept = folder
                  .trim()
                  .replace(/[/\\]+$/, "")
                  .split(/[/\\]/)
                  .pop();
                const separator = path.includes("\\") && !path.includes("/") ? "\\" : "/";
                onChange(`${path.replace(/[/\\]+$/, "")}${separator}${kept || projectFolderName(name)}`);
              }}
            />
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </Field.Root>
  );
};

import { AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useId, useState } from "react";
import { FolderPickerDialog } from "@/shared/filesystem/folder-picker";
import { BusyButton } from "../../../shared/components/busy-button";
import { Spinner } from "../../../shared/components/spinner";
import type { WorkbenchPanelRenderInput } from "../../../workbench/model";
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
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
      <h2 className="dashboard-label-heading" style={{ fontWeight: 600 }}>
        {name}
      </h2>
      {showProgress && (
        <div role="status" className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <Spinner style={{ fontSize: 16 }} />
          <p>{preparingFolder || sync.data?.offlineReady ? "Preparing project folder" : "Downloading project"}</p>
        </div>
      )}
      {showFolder && <CloudProjectFolderField folder={folder} name={name} onChange={setFolder} />}
      {!downloading && entry?.presence === "cloud-only" && <p>Cloud only</p>}
      {entry?.presence === "removing" && <p>Local removal needs attention.</p>}
      {entry && !entry.online && (
        <p style={{ color: "var(--ui-muted-foreground)" }}>Connect to Cloud to download or delete this project.</p>
      )}
      {failure && (
        <AlertMessage status="error" compact role="alert">
          {failure}
        </AlertMessage>
      )}
      <div
        style={{
          display: "flex",
          alignItems: "start",
          gap: "var(--pstdio-space-lg)",
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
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
        </div>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <SdkButton ref={backButton} data-variant="ghost" data-size="sm" onClick={back}>
            Back
          </SdkButton>
          {checkDownload ? (
            <SdkButton data-size="sm" data-variant="outline" onClick={() => void checkDownload()}>
              Check download
            </SdkButton>
          ) : null}
          {discardDownload ? (
            <SdkButton data-size="sm" data-variant="destructive" onClick={discardDownload}>
              Discard attempt
            </SdkButton>
          ) : null}
          {showDownload && (
            <BusyButton disabled={!canDownload} onClick={requestDownload} data-size="sm" busy={downloadPending}>
              {failure ? "Retry" : "Download"}
            </BusyButton>
          )}
          {needsFolder && (
            <BusyButton disabled={!canOpenInFolder} onClick={openInFolder} data-size="sm" busy={openingInFolder}>
              Open
            </BusyButton>
          )}
        </div>
      </div>
    </div>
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
  const folderId = useId();
  const [browsing, setBrowsing] = useState(false);
  return (
    <div className="dashboard-stack">
      <label htmlFor={folderId}>Project folder</label>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", width: "100%" }}>
        <SdkInput
          id={folderId}
          aria-describedby={folderId + "-hint"}
          data-size="sm"
          value={folder}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <SdkButton data-variant="outline" data-size="sm" disabled={disabled} onClick={() => setBrowsing(true)}>
          Browse
        </SdkButton>
      </div>
      <p id={folderId + "-hint"} className="dashboard-text-small">
        A new folder for the project's files. A folder copy from another device is restored there.
      </p>
      {browsing && (
        <FolderPickerDialog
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
      )}
    </div>
  );
};

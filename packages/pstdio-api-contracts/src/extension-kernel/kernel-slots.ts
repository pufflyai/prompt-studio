import type { AccountStatus } from "../account";
import type { ProjectSyncStatus } from "../project-sync";
import { workbenchResourceKinds } from "./builtin-refs";
import { eventRef } from "./refs";
import { defineSlot } from "./slots";
import type { Struct } from "./types/json";
import type { ResourceAnchor, ResourceRenumberedEvent } from "./types/resources";
import type { ExtensionWorkspace } from "./types/workspaces";

const hostEventRef = <TPayload extends Struct>(id: string) => eventRef<TPayload>({ extensionId: "pstdio", id });

const resourceMenuSlotRef = (resourceKind: { id: string }, id: string) =>
  defineSlot<Struct, "menu">(`${resourceKind.id}.${id}`, { kind: "menu" });

/** Provider that owns the workspace location and lifecycle. */
export type WorkspaceType = string;

export interface WorkspaceProvisionPayload {
  projectId: string;
  workspaceId: string;
  workspace: ExtensionWorkspace;
  /** Absolute local workspace directory to materialize files into. */
  workspaceDir: string;
  /** Local home directory of the project, absent when its default workspace has no local target. */
  projectDir?: string;
  providerId: string;
}

export interface SessionLifecyclePayload {
  projectId: string;
  sessionId: string;
  sessionStatus?: string;
  originalSessionId?: string;
  workspace?: ExtensionWorkspace;
  workspaceId?: string;
  workspaceDir?: string;
  branch?: string;
  anchors?: ResourceAnchor[];
}

export interface WorktreeRemovedPayload {
  projectId: string;
  repoPath?: string;
  worktreePath: string;
  workspace?: ExtensionWorkspace;
  workspaceId?: string;
  anchors?: ResourceAnchor[];
}

export interface CommitPayload {
  projectId: string;
  repoPath?: string;
  worktreePath?: string;
  branch?: string;
  commitSha?: string;
  workspace?: ExtensionWorkspace;
  anchors?: ResourceAnchor[];
}

export interface RebasePayload {
  projectId: string;
  repoPath?: string;
  worktreePath?: string;
  branch?: string;
  workspace?: ExtensionWorkspace;
  anchors?: ResourceAnchor[];
}

export interface MergePayload extends CommitPayload {
  /** Source worktree revision included in a host-owned squash merge. */
  sourceCommitSha?: string;
}

export interface ConflictPayload {
  projectId: string;
  operation: "rebase" | "merge";
  repoPath?: string;
  worktreePath?: string;
  branch?: string;
  workspace?: ExtensionWorkspace;
  anchors?: ResourceAnchor[];
}

export const projectSlots = {
  sidenav: defineSlot<Struct, "panel">("project.sidenav", { kind: "panel" }),
  headerPrimary: resourceMenuSlotRef(workbenchResourceKinds.project, "headerPrimary"),
  headerOverflow: resourceMenuSlotRef(workbenchResourceKinds.project, "headerOverflow"),
  settingsPanels: defineSlot<Struct, "settings">("project.settings", { kind: "settings" }),
};

/** Context captured when a person invokes an action on selected editor text. */
export type EditorSelectionContext = {
  selection: {
    text: string;
    start: { line: number; column: number };
    end: { line: number; column: number };
    documentPath?: string;
  };
};
export const editorSlots = {
  selection: defineSlot<EditorSelectionContext, "menu">("editor.selection", { kind: "menu" }),
};

export const sessionSlots = {
  headerPrimary: resourceMenuSlotRef(workbenchResourceKinds.session, "headerPrimary"),
  headerOverflow: resourceMenuSlotRef(workbenchResourceKinds.session, "headerOverflow"),
};

export const workspaceSlots = {
  headerPrimary: resourceMenuSlotRef(workbenchResourceKinds.workspace, "headerPrimary"),
  headerOverflow: resourceMenuSlotRef(workbenchResourceKinds.workspace, "headerOverflow"),
  sidenav: defineSlot<Struct, "panel">("workspace.sidenav", { kind: "panel" }),
};

export const projectEvents = {
  opened: hostEventRef<{ projectId: string }>("project.opened"),
};

export const accountEvents = {
  /** This device's public account status changed, including sign-in recovery. */
  changed: hostEventRef<AccountStatus>("account.changed"),
  /** The project's derived sync status changed. The host sends it only when the status differs. */
  projectSyncChanged: hostEventRef<ProjectSyncStatus & { projectId: string }>("account.project-sync.changed"),
};

/** View dependencies delivered by the host when synced project data changes. */
export const viewDataEvents = {
  projectsChanged: hostEventRef<{ projectId: string }>("view.projects.changed"),
  /** Refresh command discovery after the project's extension metadata settles. */
  extensionsChanged: hostEventRef<{ projectId: string }>("view.extensions.changed"),
  extensionCatalogChanged: hostEventRef<{ projectId?: string }>("view.extension-catalog.changed"),
  /** Accepted translation bundles changed the extension's host-rendered presentation. */
  extensionTranslationsChanged: hostEventRef<{ projectId: string; extensionId: string }>(
    "view.extension-translations.changed",
  ),
  featureFlagsChanged: hostEventRef<{ projectId: string }>("view.feature-flags.changed"),
  recentResourcesChanged: hostEventRef<{ projectId: string }>("view.recent-resources.changed"),
  boardViewsChanged: hostEventRef<{ projectId: string }>("view.board-views.changed"),
  resourceAnchorsChanged: hostEventRef<{ projectId: string }>("view.resource-anchors.changed"),
  /** Owner data, availability, or host resource presentation changed. */
  resourcesChanged: hostEventRef<{ projectId: string }>("view.resources.changed"),
  sessionsChanged: hostEventRef<{ projectId: string }>("view.sessions.changed"),
  workspacesChanged: hostEventRef<{ projectId: string }>("view.workspaces.changed"),
  repositoriesChanged: hostEventRef<{ projectId: string }>("view.repositories.changed"),
};

export const sessionEvents = {
  started: hostEventRef<SessionLifecyclePayload & { anchors?: ResourceAnchor[] }>("session.started"),
  resumed: hostEventRef<SessionLifecyclePayload>("session.resumed"),
  /** The session asked the person a question and waits for the answer. */
  awaitingInput: hostEventRef<SessionLifecyclePayload>("session.awaitingInput"),
  /** The run ended with status `completed`. */
  succeeded: hostEventRef<SessionLifecyclePayload>("session.succeeded"),
  /** The run ended with status `failed`. */
  failed: hostEventRef<SessionLifecyclePayload>("session.failed"),
  /**
   * The run ended with any terminal status: `completed`, `failed`, `cancelled`, or `disconnected`.
   * Read `sessionStatus` to tell them apart.
   */
  completed: hostEventRef<SessionLifecyclePayload & { anchors?: ResourceAnchor[] }>("session.completed"),
};

export const resourceEvents = {
  renumbered: hostEventRef<ResourceRenumberedEvent>("resource.renumbered"),
};

export const workspaceEvents = {
  created: hostEventRef<{ workspace: ExtensionWorkspace }>("workspace.created"),
  /** Awaited: harness extensions sync their agent dir into the working tree. Gates workspace readiness. */
  provision: hostEventRef<WorkspaceProvisionPayload>("workspace.provision"),
  /** Fire-and-forget after the workspace is ready: background setup (deps install, builds). */
  ready: hostEventRef<WorkspaceProvisionPayload>("workspace.ready"),
  deleted: hostEventRef<{ workspace: ExtensionWorkspace }>("workspace.deleted"),
};

export const worktreeEvents = {
  removed: hostEventRef<WorktreeRemovedPayload>("worktree.removed"),
};

export const gitEvents = {
  committed: hostEventRef<CommitPayload>("git.committed"),
  rebased: hostEventRef<RebasePayload>("git.rebased"),
  merged: hostEventRef<MergePayload>("git.merged"),
  conflicted: hostEventRef<ConflictPayload>("git.conflicted"),
};

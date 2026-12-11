import type { SqliteDbClient } from "../db/connection.sqlite";
import { createSqliteAutomationTokensService } from "./automation-tokens";
import { createSqliteCredentialsService } from "./credentials";
import { createSqliteExtensionsService } from "./extensions";
import { createSqliteFilesService } from "./files";
import { createSqliteHistoryChangesService } from "./history-changes";
import { withHistoryJournal } from "./history-journal";
import {
  createSqliteMetaService,
  createSqlitePreferencesService,
  createSqliteProjectionsService,
  createSqliteScheduleCursorsService,
} from "./local-state";
import { createSqliteNotificationsService } from "./notifications";
import { createSqliteProjectsService } from "./projects";
import { createSqliteQueueService } from "./queue";
import { createSqliteResourceRemovals } from "./resource-removals";
import { createSqliteSessionsService } from "./sessions";
import { createSqliteWorkspacesService } from "./workspaces";

export const createSqliteCoreServices = (db: SqliteDbClient) => ({
  projects: createSqliteProjectsService(db),
  workspaces: withHistoryJournal(db, "workspace", createSqliteWorkspacesService(db)),
  sessions: withHistoryJournal(db, "session", createSqliteSessionsService(db)),
  queue: withHistoryJournal(db, "queue", createSqliteQueueService(db)),
  credentials: createSqliteCredentialsService(db),
  extensions: createSqliteExtensionsService(db),
  files: withHistoryJournal(db, "file", createSqliteFilesService(db)),
  notifications: createSqliteNotificationsService(db),
  tokens: createSqliteAutomationTokensService(db),
  preferences: createSqlitePreferencesService(db),
  projections: createSqliteProjectionsService(db),
  schedules: createSqliteScheduleCursorsService(db),
  meta: createSqliteMetaService(db),
  history: createSqliteHistoryChangesService(db),
  resourceRemovals: createSqliteResourceRemovals(db),
});

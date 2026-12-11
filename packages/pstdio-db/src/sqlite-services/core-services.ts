import type { SqliteDbClient } from "../db/connection.sqlite";
import { createSqliteAutomationTokensService } from "./automation-tokens";
import { createSqliteCredentialsService } from "./credentials";
import { createSqliteExtensionsService } from "./extensions";
import { createSqliteFilesService } from "./files";
import { createSqliteHistoryChangesService } from "./history-changes";
import {
  createSqliteMetaService,
  createSqlitePreferencesService,
  createSqliteProjectionsService,
  createSqliteScheduleCursorsService,
} from "./local-state";
import { createSqliteNotificationsService } from "./notifications";
import { createSqliteProjectsService } from "./projects";
import { createSqliteQueueService } from "./queue";
import { createSqliteSessionsService } from "./sessions";
import { createSqliteWorkspacesService } from "./workspaces";

export const createSqliteCoreServices = (db: SqliteDbClient) => ({
  projects: createSqliteProjectsService(db),
  workspaces: createSqliteWorkspacesService(db),
  sessions: createSqliteSessionsService(db),
  queue: createSqliteQueueService(db),
  credentials: createSqliteCredentialsService(db),
  extensions: createSqliteExtensionsService(db),
  files: createSqliteFilesService(db),
  notifications: createSqliteNotificationsService(db),
  tokens: createSqliteAutomationTokensService(db),
  preferences: createSqlitePreferencesService(db),
  projections: createSqliteProjectionsService(db),
  schedules: createSqliteScheduleCursorsService(db),
  meta: createSqliteMetaService(db),
  history: createSqliteHistoryChangesService(db),
});

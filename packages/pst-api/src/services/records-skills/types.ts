import type { ExtensionDiagnostic } from "pst-api-contracts";
import type { ProjectExtensionRuntimeCatalog } from "../../features/extensions/project-extension-runtime-catalog";
import type { ProjectExtensionRuntimeSnapshot } from "../../features/extensions/project-extension-runtime-snapshot";
import type { EventBus } from "../../features/sync/event-bus";
import type { createCorePreferences } from "../core-records/preferences";
import type { createExtensionService } from "../extension-service";
import type { RecordsService } from "../records/types";
import type { ExtensionSkillMetadata } from "../skill-catalog";
import type { RecordSkillSource } from "./read";

export interface RecordsSkillsInput {
  records: RecordsService;
  preferences: Pick<ReturnType<typeof createCorePreferences>, "get" | "set" | "withOwnerAdmission">;
  catalog: Pick<
    ProjectExtensionRuntimeCatalog,
    "get" | "readPublishedSnapshot" | "subscribeInvalidation" | "reportContributionDiagnostics"
  >;
  readSource: ReturnType<typeof createExtensionService>["getProjectExtensionInstance"];
  eventBus?: Pick<EventBus, "emit">;
  onChanged?(projectId: string): void | Promise<void>;
  onError?(error: unknown): void;
}
interface UnitIdentity {
  id: string;
  source: RecordSkillSource;
  sourcePath: string;
  instanceSourcePath: string;
}
export type SkillUnit = UnitIdentity &
  ({ type: "static"; skill: ExtensionSkillMetadata } | { type: "records"; kind: string });
export interface SkillContext {
  projectId: string;
  snapshot: ProjectExtensionRuntimeSnapshot;
  units: SkillUnit[];
  packageSkills: Map<string, ExtensionSkillMetadata[]>;
  diagnostics: Map<string, Map<string, ExtensionDiagnostic>>;
}

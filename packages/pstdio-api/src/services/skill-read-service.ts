import type { Page, PageQuery, Skill } from "pstdio-api-contracts";
import type { createRecordsSkillService } from "./records-skills/catalog";
import type { createSkillService } from "./skill-service";

export type SkillService = ReturnType<typeof createSkillService> | ReturnType<typeof createRecordsSkillService>;

/** Host consumers read a declared catalog; only the legacy provider exposes project-skill CRUD. */
export interface SkillReadService {
  storage: "legacy" | "records";
  list(projectId: string): Promise<Skill[]>;
  query(projectId: string, input?: PageQuery): Promise<Page<Skill>>;
  getByName(projectId: string, name: string): Promise<Skill | null>;
  setPreference(
    projectId: string,
    name: string,
    input: { description?: string; enabled?: boolean; title?: string },
  ): Promise<Skill | null>;
  close(): Promise<void>;
}

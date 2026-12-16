import type { Page, PageQuery, SkillDetails, SkillWithContentDetails } from "pstdio-api-contracts";
import type { Skill, SkillWithContent } from "../resources";
import { pageQuery } from "./page-query";
import type { RequestFn } from "./request";

export type SkillClient = {
  query(projectId: string, input?: PageQuery): Promise<Page<Skill & SkillDetails>>;
  get(projectId: string, skillName: string): Promise<SkillWithContent & SkillWithContentDetails>;
};

export const createSkillClient = (request: RequestFn): SkillClient => ({
  query: (projectId, input) => request(`/v1/projects/${encodeURIComponent(projectId)}/skills/query${pageQuery(input)}`),
  get: (projectId, skillName) =>
    request(`/v1/projects/${encodeURIComponent(projectId)}/skills/${encodeURIComponent(skillName)}`),
});

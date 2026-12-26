import { collectPages } from "@pstdio/sdk/client";
import { apiClient } from "@/features/api-client";

export const listProjects = async (): Promise<import("@pstdio/sdk/resources").Project[]> =>
  collectPages(apiClient().projects.query);

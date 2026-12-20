export const harnessParamsPreferenceKey = (projectId: string, agentId: string) => ({
  scope: "project" as const,
  scope_id: projectId,
  extension_id: "",
  key: `harness:${agentId}:params`,
});

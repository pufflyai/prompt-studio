import { ProjectDefaultsCard } from "./project-defaults-card";

export const RuntimeSettingsPanel = ({ projectId }: { projectId?: string }) =>
  projectId ? <ProjectDefaultsCard projectId={projectId} /> : null;

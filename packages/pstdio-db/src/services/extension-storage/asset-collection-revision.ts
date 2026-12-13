// A scan may span several requests. An intervening publisher invalidates the entire proof.
const watchedProjects = new Map<string, { revision: number; watchers: number }>();

export const watchAssetCollectionRevision = (projectId: string) => {
  const project = watchedProjects.get(projectId) ?? { revision: 0, watchers: 0 };
  project.watchers++;
  watchedProjects.set(projectId, project);
  return {
    current: () => project.revision,
    close: () => {
      if (--project.watchers === 0) watchedProjects.delete(projectId);
    },
  };
};

export const noteStoragePublication = (projectId: string) => {
  const project = watchedProjects.get(projectId);
  if (project) project.revision++;
};

export const curatedVersion = "0.46.0";

interface ReleaseNotes {
  version: string;
  notes: string[];
}

export const selectRelease = (host: string, latest: ReleaseNotes) => {
  if (host === "dev" || host.replace(/^v/, "") === latest.version) return latest;
};

// Vite injects only the latest public notes, never the entire release history.
declare const __PSTDIO_RELEASE__: ReleaseNotes;
export const currentRelease = (host: string) =>
  typeof __PSTDIO_RELEASE__ === "undefined" ? undefined : selectRelease(host, __PSTDIO_RELEASE__);

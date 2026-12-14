interface DesktopFileBridge {
  getAppInfo(): Promise<{ platform: string }>;
  revealInFinder(path: string): Promise<void>;
  /** Missing in desktop builds older than the native folder dialog. */
  chooseFolder?(input?: { title?: string; buttonLabel?: string }): Promise<string | null>;
}

export const getDesktopFileBridge = () =>
  (globalThis as typeof globalThis & { promptStudioDesktop?: DesktopFileBridge }).promptStudioDesktop;

interface DesktopFileBridge {
  getAppInfo(): Promise<{ platform: string }>;
  revealInFinder(path: string): Promise<void>;
}

export const getDesktopFileBridge = () =>
  (globalThis as typeof globalThis & { promptStudioDesktop?: DesktopFileBridge }).promptStudioDesktop;

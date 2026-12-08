import type { IpcMain, IpcMainInvokeEvent, WebContents } from "electron";
import { DESKTOP_CHANNELS } from "../desktop-api";
import { parseTitleBarGeometry } from "../windows/title-bar-geometry";

interface TitleBarGeometryIpcOptions {
  ipcMain: IpcMain;
  windowForSender: (event: IpcMainInvokeEvent) => { source: WebContents; webContents: WebContents[] };
}

export const registerTitleBarGeometryIpc = (options: TitleBarGeometryIpcOptions) => {
  const { ipcMain, windowForSender } = options;
  ipcMain.handle(DESKTOP_CHANNELS.requestTitleBarGeometry, (event) => {
    const { source } = windowForSender(event);
    source.send(DESKTOP_CHANNELS.requestTitleBarGeometry);
  });
  ipcMain.handle(DESKTOP_CHANNELS.titleBarGeometry, (event, value: unknown) => {
    const { source, webContents } = windowForSender(event);
    // Only the BrowserWindow's document can observe the native overlay. An
    // embedded WebContentsView has its own, empty Window Controls Overlay API.
    if (event.sender.id !== source.id) throw new Error("Title bar geometry must come from the native window");
    const geometry = parseTitleBarGeometry(value);
    for (const contents of webContents) {
      if (contents.id !== source.id && !contents.isDestroyed())
        contents.send(DESKTOP_CHANNELS.titleBarGeometryChanged, geometry);
    }
  });
  return () => {
    ipcMain.removeHandler(DESKTOP_CHANNELS.requestTitleBarGeometry);
    ipcMain.removeHandler(DESKTOP_CHANNELS.titleBarGeometry);
  };
};

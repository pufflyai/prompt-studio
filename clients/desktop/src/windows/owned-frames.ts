import type { WebContents } from "electron";
import type { OwnedFrame } from "../performance/process-attribution";

export const ownedFrames = (owners: { owner: OwnedFrame["owner"]; contents: WebContents }[]) =>
  owners.flatMap(({ owner, contents }) => {
    if (contents.isDestroyed()) return [];
    const mainFrame = contents.mainFrame;
    // Frames replaced by a navigation stay in the tree until their unload ends.
    return mainFrame.framesInSubtree
      .filter((frame) => !frame.detached)
      .map(
        (frame): OwnedFrame => ({
          owner,
          isMainFrame: frame === mainFrame,
          osProcessId: frame.osProcessId,
          url: frame.url,
        }),
      );
  });

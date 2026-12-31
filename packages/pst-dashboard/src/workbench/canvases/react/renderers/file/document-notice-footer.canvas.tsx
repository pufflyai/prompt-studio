import { frame, variants } from "../../../example-frame";
import * as DocumentNoticeFooterExamples from "./document-notice-footer.examples";
import * as FileRendererErrorNoticeExamples from "./file-renderer-error-notice.examples";
import * as FileRendererPathHeaderExamples from "./file-renderer-path-header.examples";
import * as SharedTextEditorsExamples from "./shared-text-editors.examples";
import * as VideoExamples from "./video.examples";

export default { title: "Product/Workbench/Files/Viewing and saving" };

export const StickyFooter = {
  name: "Document notices",
  fullscreen: true,
  ...frame(DocumentNoticeFooterExamples.default, DocumentNoticeFooterExamples.StickyFooter),
};

export const RetainedDraft = {
  name: "Removed file",
  ...frame(FileRendererErrorNoticeExamples.default, FileRendererErrorNoticeExamples.RetainedDraft),
};

export const Saved = {
  name: "Save status",
  ...variants(FileRendererPathHeaderExamples.default, {
    Saved: FileRendererPathHeaderExamples.Saved,
    Unsaved: FileRendererPathHeaderExamples.Unsaved,
    Saving: FileRendererPathHeaderExamples.Saving,
  }),
};

export const SharedTextEditors = {
  name: "Shared text editors",
  fullscreen: true,
  ...frame(SharedTextEditorsExamples.default, SharedTextEditorsExamples.SharedTextEditors),
};

export const LifecycleAndRecovery = {
  name: "Lifecycle and recovery",
  fullscreen: true,
  ...frame(SharedTextEditorsExamples.default, SharedTextEditorsExamples.LifecycleAndRecovery),
};

export const Video = { name: "Video playback", ...frame(VideoExamples.default, VideoExamples.Video) };

import runtimeScript from "pst-extensions/bridge/webview-runtime.bundle.js?raw";
import { createArtifactsBridgeDocument } from "./bridge-document";

export const createCanvasArtifactsBridgeDocument = () => createArtifactsBridgeDocument({ runtimeScript });

import { createMemoryStorage } from "@pstdio/sdk/testing";
import { previewRunIndex } from "./preview-record";
import { runRecoveryIndex } from "./run-recovery";

export const createRunStorage = () => createMemoryStorage({ indexes: [runRecoveryIndex, previewRunIndex] });

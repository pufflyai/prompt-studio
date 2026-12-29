// Storage primitives shared with the one-time importer. Keep engine-specific code in the importer.
export { attachFiles } from "./db/attach-files";
export { createDatabaseAdmission } from "./db/database-admission";
export { attachDatabaseAuthority } from "./db/database-authority";
export { flushDirectory } from "./db/flush-directory";
export { acquireHomeLock } from "./db/home-lock";
export { idleFileBatches, removeIdleEntry } from "./db/idle-file-batches";
export { canonicalDbPath } from "./db/paths";
export { queryMeasurements, startQuery } from "./db/query-operation";
export { renameWithWindowsSharing } from "./db/rename-with-windows-sharing";
export { scheduleCleanup } from "./db/schedule-cleanup";
export { client, sqliteRead } from "./db/sqlite/driver";
export { createSqliteDb, openFile } from "./db/sqlite/open";
export { execute } from "./db/sqlite/requests";
export { initialize } from "./db/sqlite/schema";
export {
  assertStorageOwnerAdmitted,
  assertStorageProjectAdmitted,
  retainUnadmittedOwner,
  storageOwnerAdmissionPending,
  storageProjectAdmissionPending,
  unadmittedExtensionProjects,
  unadmittedStorageOwners,
} from "./db/storage-admission";
export { timestampSortKey, timestampToIso } from "./db/time";
export { noteStoragePublication } from "./services/extension-storage/asset-collection-revision";
export { createCommitQueue } from "./services/extension-storage/commit-queue";
export { dataMigrationContext } from "./services/extension-storage/data-migration-context";
export { createDocumentCache, type LoadedDocument } from "./services/extension-storage/document-cache";
export { withDocumentFileBatch } from "./services/extension-storage/document-file-context";
export {
  attachDocumentCollector,
  createDocumentFiles,
  type DocumentFileHead,
  documentFilesFor,
  trackDocumentFiles,
  withDocumentFileTransaction,
} from "./services/extension-storage/document-files";
export {
  assertNotRetainedDocument,
  localDocumentKey,
  nativeDocumentId,
  roomDocumentId,
} from "./services/extension-storage/document-kind";
export {
  attachIndexNodeFiles,
  createIndexNodeFiles,
  createMemoryIndexNodeFiles,
  type IndexNodeFiles,
  indexNodeFilesFor,
  sortIndexChildren,
} from "./services/extension-storage/index-node-files";
export { copyOwnerReceipts, legacyNodePrefix } from "./services/extension-storage/index-node-upgrade";
export { jsonBatches } from "./services/extension-storage/json-batches";
export { createLogIndexCache } from "./services/extension-storage/log-index-cache";
export { NativeDocumentRoomError } from "./services/extension-storage/native-document-errors";
export { numberOwner, releasedNumberOwners } from "./services/extension-storage/number-owner";
export {
  exposeOrderedTextFrontier,
  readOrderedTextFrontier,
} from "./services/extension-storage/ordered-native-frontier";
export {
  isOrderedNativeRequest,
  orderedNativeRequestPrefix,
} from "./services/extension-storage/ordered-native-identity";
export { stageMapUndo } from "./services/extension-storage/ordered-number-stage-undo";
export { pendingOrderedOperations } from "./services/extension-storage/ordered-pending";
export {
  applyBoundedOrderedOperation,
  projectBoundedOrderedOperation,
} from "./services/extension-storage/ordered-policy";
export {
  collectOrderedReceiptNodes,
  createOrderedManifestCache,
  orderedIndexBlobDocumentId,
} from "./services/extension-storage/ordered-receipts-blobs";
export { receiptRoots } from "./services/extension-storage/ordered-receipts-state";
export { compileOrderedGroup } from "./services/extension-storage/ordered-record-compiler";
export {
  holdLocalSettlement,
  localSettlementHeld,
  releaseLocalSettlement,
} from "./services/extension-storage/ordered-settlement-hold";
export { decodeOrderedJson, encodeOrderedJson } from "./services/extension-storage/ordered-sql";
export { forgetPendingSummary, projectSummaries } from "./services/extension-storage/ordered-status-cache";
export { orderedOwnerJoinedCloud } from "./services/extension-storage/ordered-stream-state";
export { personalIndexKey, personalIndexPages } from "./services/extension-storage/personal-index-pages";
export {
  decodeProjectionValue,
  encodeProjectionValue,
  projectionBytesTag,
  projectionFoldedTag,
  projectionKey,
  projectionStringBytes,
  projectionStringTag,
  projectionSubstringBytes,
} from "./services/extension-storage/record-projection-codec";
export {
  createRecordStreamReferences,
  type RecordStreamDependencies,
} from "./services/extension-storage/record-stream-references";
export { type RecoveryRecord, recoveryEdits } from "./services/extension-storage/recovery-edits";
export {
  createRecoveryFiles,
  decompressRecoveryBytes,
  type PreparedRecoveryBytes,
  prepareRecoveryBytes,
  type RecoveryBytes,
  type RecoveryReference,
  recoveryFilesFor,
} from "./services/extension-storage/recovery-files";
export { dueRecoveryHours, planRecoverySlots, type RecoveryHours } from "./services/extension-storage/recovery-slots";
export { retainedPageKey } from "./services/extension-storage/retained-page-format";
export { createRetainedPages } from "./services/extension-storage/retained-pages";
export { type RetainedRecord, validateRetainedRecord } from "./services/extension-storage/retained-records";
export type { StorageDiagnostics } from "./services/extension-storage/storage-diagnostics";
export { deriveShorthand } from "./services/projects/derive-shorthand";
export { pageBoundary, pageLimit, queryPage } from "./services/query-page";

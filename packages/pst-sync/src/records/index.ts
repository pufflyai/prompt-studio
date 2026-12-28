export { type MovableRecords, moveCollection } from "./collection-move";
export { commitCurrentBatch } from "./current-batch";
export { recordTypeName } from "./document-edits";
export { documentRecordTypes, type RecordType, readDocumentRecord } from "./document-record";
export { type DocumentSnapshot, findDocumentReplacements, snapshotDocumentRecords } from "./document-replacements";
export { createDocumentStorage, type LockedRecords } from "./document-storage";
export { createLegacyRecordStorage } from "./legacy";
export { queryIdentityKey, recordQueryIdentity } from "./memory-query-identities";
export { memoryRecordAggregate as aggregateSelection } from "./memory-record-aggregate";
export { compareRecords, createMemoryRecordQueries, createQueryPredicate } from "./memory-record-queries";
export {
  collectionMoveMarkerId,
  collectionRecordPrefix,
  initialRecordRevision,
  recordKeyPrefix,
  scopeRecordStorage,
  storageRecordId,
} from "./namespaces";
export { nativeAssetBaseline, nativeAssetBindingBaseline } from "./native-asset-source";
export {
  bindRecordText,
  bindRecordTextAsset,
  type NativeRecordSources,
  nativeFieldValue,
  nativeTextAssetKey,
  prepareRecordTextEdit,
  readNativeRecordSources,
  recordTextBindingUpdate,
  setNativeFieldValue,
} from "./native-record-source";
export { operationDependencies } from "./ordered-dependencies";
export {
  applyJsonChanges,
  jsonPointer,
  observeJson,
  overlappingJsonStamps,
  parseJsonPointer,
  pathsOverlap,
  replacementChanges,
} from "./ordered-json";
export { prepareOrderedLocalAdoption } from "./ordered-local-adoption";
export {
  OrderedMoveGuardError,
  type OrderedMoveInput,
  OrderedMoveTargetExistsError,
  type OrderedRecordMove,
  prepareOrderedMove,
} from "./ordered-move";
export { forwardDisplacedSave, planCatchUpMoves, prepareCatchUpMoves } from "./ordered-move-forward";
export { type StrandedOrigin, traceMoveDescendants } from "./ordered-move-lineage";
export { collectionMovePairs } from "./ordered-move-stamps";
export {
  applyOrderedNativeOperation,
  orderedNativeDependenciesReady,
  projectOrderedNativeOperation,
  validateOrderedNativeOperation,
} from "./ordered-native-operation";
export {
  applyOrderedOperation,
  type OrderedAdmission,
  type OrderedBase,
  type OrderedDecision,
  type OrderedEdit,
  type OrderedOperation,
  type OrderedRecord,
  type OrderedSkip,
  observeOrderedRecord,
  orderedBase,
  prepareOrderedOperation,
  projectOrderedOperation,
} from "./ordered-operation";
export {
  readOrderedObservation,
  verifyOrderedAdmission,
  verifyOrderedOperation,
  verifyOrderedRecord,
} from "./ordered-operation-wire";
export { applyBoundedOrderedOperation, projectBoundedOrderedOperation } from "./ordered-policy";
export { type OrderedBody, orderedBody, orderedProjection } from "./ordered-projection";
export { compileOrderedGroup } from "./ordered-record-compiler";
export { editOrderedShared } from "./ordered-shared";
export {
  OrderedTextCausalityError,
  type OrderedTextChange,
  type OrderedTextDependency,
  type OrderedTextState,
  openOrderedText,
  prepareOrderedText,
  readOrderedPath,
} from "./ordered-text";
export { compileOrderedText } from "./ordered-text-compiler";
export { orderedTextLifetime } from "./ordered-text-lifetime";
export {
  type ProjectInfo,
  projectInfoDocumentId,
  projectInfoState,
  readProjectInfo,
  writeProjectInfo,
} from "./project-info";
export { adoptionEdit, mergeJson } from "./record-adoption";
export { orderDependencyRecords } from "./record-dependency-order";
export { hasEarlierRecordLifetime, recordLifetime } from "./record-lifetime";
export {
  compareQueryValues,
  encodeQueryCursor,
  fieldValue,
  matchesPredicate,
  prepareRecordQuery,
  queryField,
  typedFieldValue,
  validateComputedConditions,
  validateIndexes,
  validatePredicate,
} from "./record-query";
export { indexedRecordValue } from "./record-query-collection";
export { loadQueryIndexDependencies } from "./record-query-dependencies";
export {
  aggregateOptions,
  compareAggregateGroups,
  relatedQueryIndexes,
  requestedRecordIndex,
  validateRelatedQueryFields,
} from "./record-query-options";
export { isLocaleQueryText } from "./record-query-string-order";
export { recordQueryTextOrders } from "./record-query-text-order";
export { histogramResult, statisticOptions, topValuesResult } from "./record-statistics";
export {
  adoptResourceDocument,
  editResourceDocument,
  mergeResourceDocument,
  type ResourceMigration,
  resourceDocumentState,
  retainedResourceBody,
  retainedResourceValue,
} from "./resource-document";
export type { NumberedResource } from "./resource-numbers";
export {
  coreOwnerId,
  rememberResourceNumber,
  resourceNumbers,
  resourceNumbersDocumentId,
  resourceShorthand,
} from "./resource-numbers";
export type { GroupCommit } from "./types";

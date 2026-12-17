// packages/core/schemas/src/common/crud/index.ts

/**
 * @fileoverview CRUD barrel
 * @description CRUD wire schemas (bulk) and the CRUD rules: one module per operation
 * (`create`, `update` with the logical delete `remove`, `read`), their result (`prepared`),
 * the write access rule (`access`) and the shared status rule (`status`). Every CRUD site applies the rules through these
 * functions only. What a caller must send (`writer`, CRUD rule 9) narrows the write schemas
 * per caller.
 *
 * @version 0.2.0
 * @since 0.2.0
 * @author AMBROISE PARK Consulting
 */

export * from './bulk';
export { createStatus, prepareCreate } from './create';
export { prepareRemove, prepareUpdate, updateCheck, updateNeedsStored } from './update';
export {
  assertCanRead,
  hasTimeCondition,
  hiddenStatusesFor,
  isReadableBy,
  operandFits,
  passesCondition,
  readAccessRefusal,
  readExpiryOf,
  readFilterOf,
  resolveOperand,
  ROW_CONDITION_OPERATORS,
} from './read';
export type { ReadAccessCheck, ReadAccessRefusal } from './read';
export type { UpdateInput } from './update';
export { assertWrite } from './prepared';
export { assertCanWrite, assertNotView, fieldSupplied, fieldWritable, writeAccessRefusal } from './access';
export { requiredByConditions, storedRequired, storedRequiredIssues, unwritableRequired, writeSchemasFor } from './writer';
export type { CallerWrite, StoredRequirement } from './writer';
export { UPLOAD_PATH_SEGMENT, uploadFolder, uploadPathRefusal, uploadPathRow } from './uploadPath';
export type {
  UploadFolderOwner,
  UploadPathCheck,
  UploadPathEntity,
  UploadPathOperation,
  UploadPathRefusal,
} from './uploadPath';
export { serviceWriteName, serviceWrites } from './serviceWrites';
export type { ServiceWriteOp, ServiceWriteRequests, ServiceWrites } from './serviceWrites';
export type {
  WriteAccessCheck,
  WriteAccessOperation,
  WriteAccessRefusal,
} from './access';
export type {
  CreateSchemas,
  PreparedWrite,
  UpdateSchemas,
  WriteIssue,
  WriteSchema,
  WriteSchemas,
} from './prepared';
// The status matrix questions (`STATUS_MATRIX`, @donotdev/types): what a status can do.
// The write-schema choice (`writeSchemaFor`, `entersVisibleStatus`) stays private: every
// site applies it through the rule functions above.
export { statusCan, statusesThat, statusOf, statusReadableBy } from './status';
export type { WriteSchemaKey } from './status';

// packages/core/config/utils/__tests__/readCore.ts
// The read functions of @donotdev/core/server (source), as the generated routes and the
// Vite build pass them to entityReadRules.

import { hasTimeCondition, readExpiryOf, readFilterOf } from '../../../schemas/src/common/crud/read';
import { describeEntity } from '../../../schemas/src/common/fieldSemantics';

export const READ_CORE = { describeEntity, readFilterOf, readExpiryOf, hasTimeCondition };

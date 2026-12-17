// packages/core/schemas/src/common/membership.ts

/**
 * @fileoverview Framework membership entity
 * @description Who belongs to which tenant, with which role in it: the caller's
 * `memberships` (`Caller`) are its rows, read live at each check, so removing a member
 * applies at once. A scoped entity (`scope`) admits below admin only rows of the caller's
 * tenants, and a `tenantRole` audience reads the role here. Admins write it; a member reads
 * their own rows.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

import { defineEntity } from './defineEntity';

/**
 * Framework-owned membership entity (collection `dndev_memberships`): one row per user and
 * tenant (`userId`, `tenantId`, unique together), the user's `role` in that tenant. The
 * provider adapter creates its table and indexes it on (userId, tenantId) for the tenant
 * rules of scoped entities.
 *
 * @example
 * ```typescript
 * // Server: add a member (admin caller)
 * await crud(membershipEntity).add({ userId, tenantId: siteId, role: 'editor' });
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export const membershipEntity = defineEntity({
  name: 'Membership',
  collection: 'dndev_memberships',
  fields: {
    userId: {
      name: 'userId',
      type: 'reference',
      label: 'fields.userId',
      visibility: 'user',
      editable: 'create-only',
      validation: { required: true },
    },
    tenantId: {
      name: 'tenantId',
      type: 'reference',
      label: 'fields.tenantId',
      visibility: 'user',
      editable: 'create-only',
      validation: { required: true },
    },
    role: {
      name: 'role',
      type: 'text',
      label: 'fields.role',
      visibility: 'user',
      validation: { required: true, minLength: 1 },
    },
  },
  access: { create: 'admin', read: 'admin', update: 'admin', delete: 'admin' },
  ownership: { ownerFields: ['userId'] },
  uniqueKeys: [{ fields: ['userId', 'tenantId'] }],
});

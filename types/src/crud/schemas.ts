// packages/core/types/src/crud/schemas.ts

/**
 * @fileoverview Schema-Related Type Definitions
 * @description Types for schema validation using Valibot. Defines entity schemas, field types, and validation rules.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { ComponentType } from 'react';

import * as v from 'valibot';
import {
  VISIBILITY,
  EDITABLE,
  FIELD_TYPES,
  DEFAULT_ENTITY_ACCESS,
} from './constants';
import type { SubscriptionTier, UserRole } from '../auth/constants';
import type { ConditionalBehavior } from './conditions';
import type { EntityRowFromFields, RowCondition } from './fieldSemantics';

// Re-export DEFAULT_ENTITY_ACCESS for consumers (constants.ts not exported directly)
export { DEFAULT_ENTITY_ACCESS };

// Re-export UserRole for CRUD domain types
export type { UserRole };

/**
 * Visibility level for entity fields, the string shorthands of a field's `visibility`
 * ({@link FieldVisibility}). Controls who can SEE a field - hierarchical (each level sees
 * levels below)
 *
 * Hierarchy: guest < user < admin < super
 *
 * - 'guest': Everyone (even unauthenticated)
 * - 'user': Authenticated users (see guest + user fields)
 * - 'admin': Admins (see guest + user + admin fields)
 * - 'super': Super admins (see guest + user + admin + super fields)
 * - 'technical': System fields (admins+ only, shown as read-only in forms)
 * - 'hidden': Never exposed to client (passwords, tokens, API keys)
 * - 'owner': the audience `{ owner: true }` (the row's owners, and admins)
 *
 * Override with `editable` for write permissions.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type Visibility = (typeof VISIBILITY)[keyof typeof VISIBILITY];

/**
 * One audience rule: who it admits, every key holding (AND). An entity says who in one
 * shape wherever it says who ({@link Audience}): `access.create / read / update / delete`,
 * a field's `visibility` and its `editable`.
 * - `role`: the caller's role is that role or above (`hasRoleAccess` levels)
 * - `tier`: the caller's effective subscription tier is that tier or above (`hasTierAccess`
 *   levels, `COMMON_TIER_CONFIGS`)
 * - `owner`: the caller's id is in one of the row's owner fields (`ownership.ownerFields`)
 * - `tenantRole`: the caller is a member of the row's tenant (the `scope` field's value in
 *   the caller's memberships, the framework membership entity): `true` any role, a string
 *   that role in the tenant
 *
 * Admins and above pass every key but `role` (they manage every row): an audience with a
 * rule they would pass that way admits them (the descriptor spells the `{ role: 'admin' }`
 * branch out, `normalizeAudience`).
 *
 * @example
 * ```typescript
 * { tier: 'pro' }                  // signed-in callers on the pro tier or above
 * { role: 'user', owner: true }    // a signed-in owner of the row
 * { tenantRole: 'editor' }         // an editor of the row's tenant
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export interface AudienceRule {
  /** Lowest role admitted */
  readonly role?: UserRole;
  /** Lowest effective subscription tier admitted */
  readonly tier?: SubscriptionTier;
  /** The caller owns the row (`ownership.ownerFields`) */
  readonly owner?: true;
  /** The caller is a member of the row's tenant (`scope`): any role (`true`), or that role */
  readonly tenantRole?: string | true;
}

/**
 * Who: a role (string shorthand, today's meaning: that role and above; `'owner'` =
 * `{ owner: true }`; on `access`, `'server'` = no caller, only the server), one
 * {@link AudienceRule}, or a list of rules (OR: a caller passing any rule is admitted).
 *
 * @example
 * ```typescript
 * access: { read: [{ tier: 'pro' }, { owner: true }], update: { tenantRole: 'editor' } }
 * ```
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export type Audience = UserRole | AudienceRule | readonly AudienceRule[];

/**
 * An audience in its one data form (`normalizeAudience`): a list of rules, OR between
 * rules, AND inside one. `[]` admits no caller (server only); `[{ role: 'guest' }]` admits
 * every caller. What every enforcement point (generated SQL, the CRUD service, the client
 * adapter) translates.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export type AudienceRules = readonly AudienceRule[];

/**
 * Who sees a field: a {@link Visibility} shorthand (role levels, `'owner'`, `'technical'`,
 * `'hidden'`) or an audience rule / list of rules ({@link AudienceRule}).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export type FieldVisibility = Visibility | AudienceRule | readonly AudienceRule[];

/**
 * A caller's membership of one tenant (a row of the framework membership entity,
 * `dndev_memberships`).
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export interface CallerMembership {
  /** Tenant id (the value of a scoped entity's `scope` field) */
  readonly tenantId: string;
  /** Role in that tenant (`AudienceRule.tenantRole`) */
  readonly role: string;
}

/**
 * A site visitor acting through the CRUD service (widget, AI agent): bound to one tenant by
 * the site key, never a signed-in user.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export interface CallerVisitor {
  /** Tenant the site key belongs to */
  readonly tenantId: string;
  /** Visitor id (the token's subject) */
  readonly visitorId: string;
}

/**
 * Who makes a request, as every adapter receives it: what audiences and scopes are checked
 * against. Built by the server from a verified session or a site key, never from client
 * input.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */
export interface Caller {
  /** Account id, `null` without a session (guests, visitors) */
  readonly uid: string | null;
  /** Role (`'guest'` without a session; anonymous sessions too) */
  readonly role: UserRole;
  /** Effective subscription tier (active and not expired; the lowest tier otherwise) */
  readonly tier: SubscriptionTier;
  /** Tenants the caller belongs to, read live from the membership entity */
  readonly memberships: readonly CallerMembership[];
  /** Site visitor bound to one tenant (no session) */
  readonly visitor?: CallerVisitor;
  /** Authenticator assurance level of the session (MFA: `aal2`) */
  readonly aal?: 'aal1' | 'aal2';
  /** Role the database gave the account (Supabase: `auth.users.role`, the verified token's `role`) */
  readonly databaseRole?: string;
}

/**
 * Editable level for entity fields
 * Controls who can MODIFY a field
 * - true: Anyone who can see the field
 * - false: Nobody in forms (read-only, shown from the stored record); written by app code (write class `program`)
 * - 'admin': Admin+ can edit (role hierarchy)
 * - 'super': Super only
 * - 'owner': the row's owners (and admins), `{ owner: true }`
 * - 'create-only': Editable on create, read-only after
 * - 'generated': DB-generated — hidden from forms, stripped from writes (write class `never`)
 * - 'computed': UI-computed (derived from other fields) — shown read-only in forms, written by the form (write class `derived`)
 * - an audience rule or list of rules ({@link AudienceRule}): who writes it, e.g. `{ tier: 'pro' }`
 *
 * Write classes: `describeEntity` (core/schemas/src/common/fieldSemantics.ts).
 *
 * Custom role strings (e.g. future hierarchy keys) are accepted:
 * `(string & {})` keeps known literals distinguishable for narrowing; plain `| string` would collapse to `boolean | string` and break
 * comparisons to `EDITABLE.GENERATED` / `EDITABLE.COMPUTED`.
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type Editable =
  | (typeof EDITABLE)[keyof typeof EDITABLE]
  | (string & {})
  | AudienceRule
  | readonly AudienceRule[];

/**
 * Entity-level access configuration: who does each operation ({@link Audience}).
 *
 * String shorthands keep their meaning: a role and above (`'guest'`: anyone; `'server'`: no
 * caller). On `update` / `delete` a role below admin is the row's owners of that role
 * (`{ role, owner: true }`, admins too); on `read` the row's owners always read their own
 * rows. A rule or list of rules means exactly what it says (admins added where they pass
 * all but the role).
 *
 * @default DEFAULT_ENTITY_ACCESS (read: 'guest', create/update/delete: 'admin')
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface EntityAccessConfig {
  /** Who creates rows (the row to be is the row an owner / tenant rule reads) */
  create?: Audience;
  /** Who reads rows (field visibility still applies) */
  read?: Audience;
  /** Who updates rows */
  update?: Audience;
  /** Who deletes rows */
  delete?: Audience;
  /**
   * Conditions a visitor below admin must pass to read a row, all of them (AND), on top of
   * `read` and the draft / deleted hiding. Each names a field of the entity, one
   * of `==`, `<`, `<=`, `>`, `>=`, and a literal of the field's kind or the time of the read
   * (`{ now: 'instant' }` on a timestamp field, `{ now: 'date', timeZone }` on a date field).
   * A condition on another entity goes through a mirror field ({@link EntityField.mirror}).
   * Admins read every row; owners (`ownership.ownerFields`) read their own outside the
   * conditions; a row whose condition field is empty is read by nobody below admin. Validated
   * by `defineEntity`. Enforced by the database on Supabase (the generated select policy) and
   * applied by every framework reader (`readFilterOf`, `assertCanRead`); refused on Firebase.
   *
   * @example
   * ```typescript
   * readWhen: [
   *   { field: 'startsOn', operator: '<=', value: { now: 'date', timeZone: 'Europe/Paris' } },
   *   { field: 'endsOn', operator: '>=', value: { now: 'date', timeZone: 'Europe/Paris' } },
   * ]
   * ```
   *
   * @since 0.3.16
   */
  readWhen?: readonly RowCondition[];
}

/**
 * Access of a defined entity: every operation's audience set (defaults applied by
 * `defineEntity`), the read conditions kept when given.
 *
 * @version 0.2.0
 * @since 0.3.11
 * @author AMBROISE PARK Consulting
 */
export type ResolvedEntityAccess = Required<Omit<EntityAccessConfig, 'readWhen'>> &
  Pick<EntityAccessConfig, 'readWhen'>;

/**
 * Create rate limit of an entity: at most `max` rows created per caller per
 * `windowSeconds` (fixed window). Caller: the signed-in user, else the client IP.
 *
 * Supabase: a generated `BEFORE INSERT` trigger on the framework's
 * `public.rate_limit_check`; over the limit the insert fails with SQLSTATE `PT429`, which
 * the Supabase CRUD adapter turns into a `rate-limit-exceeded` error. Applies to requests
 * made as `anon` / `authenticated` (PostgREST), never to server roles. Firestore: not
 * enforced.
 *
 * @version 0.1.0
 * @since 0.3.11
 * @author AMBROISE PARK Consulting
 */
export interface EntityCreateRateLimit {
  /** Rows a caller may create per window (positive integer) */
  max: number;
  /** Window length in seconds (positive integer) */
  windowSeconds: number;
}

/**
 * Database-enforced rate limits of an entity (validated by `defineEntity`).
 *
 * @version 0.1.0
 * @since 0.3.11
 * @author AMBROISE PARK Consulting
 */
export interface EntityRateLimitConfig {
  /** Limit on row creation per caller */
  create?: EntityCreateRateLimit;
}

/** Type derived from DEFAULT_ENTITY_ACCESS for type safety */
export type EntityAccessDefaults = typeof DEFAULT_ENTITY_ACCESS;

/**
 * Single condition for public read/update in Firestore rules.
 * Joined with && when publicCondition is an array.
 */
export interface EntityOwnershipPublicCondition {
  field: string;
  op: string;
  value: string | boolean | number;
}

/**
 * Ownership configuration for stakeholder access (marketplace-style entities).
 * When set, drives Firestore rule condition generation, list/listCard query constraints,
 * and visibility: 'owner' field masking.
 *
 * @example
 * ```typescript
 * ownership: {
 *   ownerFields: ['providerId', 'customerId'],
 *   publicCondition: [
 *     { field: 'status', op: '==', value: 'available' },
 *     { field: 'isApproved', op: '==', value: true },
 *   ],
 * }
 * ```
 */
export interface EntityOwnershipConfig {
  /** Document fields whose value is a user id (e.g. providerId, customerId) */
  ownerFields: string[];
  /** Conditions joined with && for "public" read (e.g. status == 'available') */
  publicCondition?: EntityOwnershipPublicCondition[];
}

/**
 * Supported field types for entities: the built-ins plus the custom types an app
 * declares in {@link CustomFieldOptionsMap}. Closed union, so a typo or an
 * undeclared custom type fails at typecheck instead of rendering a text input.
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type FieldType =
  | (typeof FIELD_TYPES)[number]
  | Extract<keyof CustomFieldOptionsMap, string>;

/**
 * Built-in field type union. Used internally to distinguish framework field
 * types from custom types registered via registerFieldType().
 */
export type BuiltInFieldType = (typeof FIELD_TYPES)[number];

/**
 * Map of custom field type names to their option shapes for `options.fieldSpecific`.
 * Augment this interface in your app to declare every custom field type: a type
 * not declared here is not a valid {@link FieldType}. Use `{}` when it has no options.
 *
 * @example
 * ```ts
 * // In your app (e.g. types/crud.d.ts or next to your entity):
 * import '@donotdev/core';
 * declare module '@donotdev/core' {
 *   interface CustomFieldOptionsMap {
 *     'custom-address': { extractZipCode?: boolean };
 *     'repairOperations': { maxItems?: number };
 *   }
 * }
 * ```
 * Then in entity fields: `type: 'custom-address'`, `options: { fieldSpecific: { extractZipCode: true } }` is type-checked.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface CustomFieldOptionsMap {}

/**
 * Additional UI-specific options for field rendering
 * @template T - The field type (built-in or custom string). Custom types use CustomFieldOptionsMap for fieldSpecific.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UIFieldOptions<T extends string = FieldType> {
  /** The section under which this field should be grouped */
  section?: string;

  /** Placeholder text */
  placeholder?: string;

  /** Whether to show a clear button */
  clearable?: boolean;

  /** Additional classes to apply to the field */
  className?: string;

  /** Icon to show before the field */
  prefixIcon?: ComponentType;

  /** Icon to show after the field */
  suffixIcon?: ComponentType;

  /** Custom validation message overrides */
  messages?: {
    required?: string;
    pattern?: string;
    min?: string;
    max?: string;
    minLength?: string;
    maxLength?: string;
  };

  /** Step value for numeric inputs */
  step?: T extends 'number' | 'range' ? number : never;

  /**
   * i18n key for display formatting. Replaces the raw value in lists/cards/display views.
   * The formatter calls `t(displayKey, { value })`. Supports i18next array-key fallback.
   * Use `{{value}}` in key names for dynamic lookup (interpolated before `t()` call).
   *
   * @example Single key: `displayKey: 'fields.size_display'` → locale `"{{value}}m²"` → "20m²"
   * @example Array fallback: `displayKey: ['floor_{{value}}', 'fields.floor_display']`
   *   → tries `floor_4`, falls back to `fields.floor_display`: `"{{value}}th floor"` → "4th floor"
   */
  displayKey?: string | string[];

  /**
   * Custom display value resolver. Overrides type formatter and displayKey for display views.
   * Receives the field value, the full item, and the translation function —
   * useful for cross-field conditional display with i18n.
   * Return `null` to hide the field for that item. Return a string to display it.
   *
   * @example
   * ```typescript
   * // Hide date for reserved/signed, show "Available" for past dates
   * displayValue: (value, item, t) => {
   *   if (item.status === 'reserved' || item.status === 'signed') return null;
   *   return value <= today ? t('status.available_now') : String(value);
   * }
   * ```
   */
  displayValue?: (
    value: unknown,
    item: Record<string, unknown>,
    t: (key: string, options?: Record<string, unknown>) => string
  ) => string | null;

  /** Whether to show value label for range inputs */
  showValue?: T extends 'range' ? boolean : never;

  /** Field specific options based on field type. Custom types: augment CustomFieldOptionsMap. */
  fieldSpecific?: T extends keyof CustomFieldOptionsMap
    ? CustomFieldOptionsMap[T]
    : T extends 'file' | 'files' | 'document' | 'documents'
      ? UploadFieldSpecific & {
          /**
           * Keep the files private: stored in a private bucket (`bucket`, default
           * `DEFAULT_PRIVATE_UPLOAD_BUCKET` 'private') and read only through short-lived
           * signed URLs (stored value: {@link PrivateFileAsset}, no permanent URL). Default:
           * public (permanent URL readable by anyone who has it). Supabase: `dn generate sql`
           * creates the bucket (`public = false`) with SELECT for the field's `visibility`
           * role (the reader signs the URL) and writes for its `editable` role. A bucket is
           * public or private: fields sharing it must agree. Required for every upload field
           * not visible to guests (generation fails otherwise). Firebase: rejected.
           */
          private?: boolean;
        }
      : T extends 'image' | 'images'
        ? UploadFieldSpecific & {
            /**
             * Largest stored image file in bytes (the bucket's size limit in the generated
             * storage rules). Default: `WEBP_MAX_BYTES_PER_PIXEL` x the full image box
             * (`image.maxWidth` x `image.maxHeight`): 3,317,760 bytes for 1920x1440, above
             * the worst WebP the encoder writes at any quality. `maxSize` is the limit of the
             * picked original, before processing.
             */
            storedMaxSize?: number;
          }
      : T extends 'geopoint'
        ? {
            /** Default zoom level for map */
            defaultZoom?: number;
            /** Default center position for map */
            defaultCenter?: { lat: number; lng: number };
          }
        : T extends 'map'
          ? {
              /** Label for the key input */
              keyLabel?: string;
              /** Label for the value input */
              valueLabel?: string;
              /** Label for the add button */
              addLabel?: string;
            }
          : T extends 'reference'
            ? {
                /** Field to display from the referenced entity */
                displayField?: string;
                /** Multiple fields to join as label (e.g. ['first_name', 'last_name'] → "John Doe") */
                labelFields?: string[];
                /** Fields to search in the referenced entity */
                searchFields?: string[];
                /** Maximum number of items to preload */
                preloadLimit?: number;
              }
            : T extends 'tel'
              ? {
                  /** Default country code */
                  defaultCountry?: string;
                  /** Whether to show country flags */
                  showFlags?: boolean;
                  /** Preferred country codes to show at the top of the list (e.g., ['FR', 'US', 'GB']) */
                  preferredCountries?: string[];
                  /** Custom list of country codes to show (if provided, only these countries are shown) */
                  countries?: string[];
                }
              : T extends 'address'
                ? {
                    /**
                     * Whether to enable Google Maps autocomplete (default: false)
                     * Requires env var: VITE_GOOGLE_MAPS_API_KEY (Vite) or NEXT_PUBLIC_GOOGLE_MAPS_API_KEY (Next.js)
                     */
                    enableGoogleMaps?: boolean;
                    /** Whether to extract district code for Paris addresses */
                    extractDistrictCode?: boolean;
                  }
                : T extends 'combobox'
                  ? {
                      /** Enable creating new values by typing */
                      creatable?: boolean;
                    }
                  : T extends 'switch'
                    ? {
                        /** Label shown when switch is off/unchecked */
                        uncheckedLabel?: string;
                        /** Label shown when switch is on/checked */
                        checkedLabel?: string;
                        /** Value stored when switch is off (default: false) */
                        uncheckedValue?: string | boolean;
                        /** Value stored when switch is on (default: true) */
                        checkedValue?: string | boolean;
                      }
                    : T extends 'gdprConsent'
                      ? {
                          /** Path to privacy policy page (default: '/legal/privacy') */
                          privacyPolicyPath?: string;
                          /** Path to terms of use page (default: '/legal/terms') */
                          termsPath?: string;
                        }
                      : T extends 'vector'
                        ? {
                            /**
                             * Length of the stored vector (required, positive integer): the
                             * embedding model's output size. Changing it means a reindex.
                             */
                            dimensions: number;
                          }
                        : Record<string, unknown>;
}

/**
 * Colour of a `select` option shown as a badge (the `Badge` variants of
 * `@donotdev/components`).
 *
 * @version 0.1.0
 * @since 0.3.8
 */
export type FieldOptionVariant =
  | 'default'
  | 'muted'
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'success'
  | 'warning'
  | 'destructive'
  | 'outline';

/**
 * One option of a `select` / `multiselect` / `radio` / `combobox` field
 * (`validation.options`).
 *
 * @example
 * ```typescript
 * options: [
 *   { value: 'pending', label: 'status.pending', variant: 'warning' },
 *   { value: 'shipped', label: 'status.shipped', variant: 'success' },
 * ]
 * ```
 *
 * @version 0.1.0
 * @since 0.3.8
 */
export interface FieldOption {
  /** Stored value */
  value: string;
  /** Label or i18n key (`'status.pending'`, `'crud:status.draft'`) */
  label: string;
  /**
   * Badge colour of the value in lists and detail views (`select` fields). Without
   * it, the built-in statuses get theirs (`STATUS_OPTION_VARIANTS`, `@donotdev/core`:
   * draft muted, published / available / active success, deleted / archived
   * destructive) and other values show as plain text.
   */
  variant?: FieldOptionVariant;
}

/**
 * Picture type for image fields
 * Represents uploaded image with full and thumbnail URLs
 */
export interface Picture {
  fullUrl: string;
  thumbUrl: string;
}

/**
 * `options.fieldSpecific` keys shared by every upload field type (`file`, `files`,
 * `document`, `documents`, `image`, `images`).
 *
 * @version 0.1.0
 * @since 0.3.10
 * @author AMBROISE PARK Consulting
 */
export interface UploadFieldSpecific {
  /**
   * File types to accept, HTML `accept` syntax (e.g. 'image/*,application/pdf', '.pdf'):
   * picker filter and validation of file and document fields. Document fields: replaces
   * the default document types. Image fields take images only.
   */
  accept?: string;
  /** Maximum file size in bytes */
  maxSize?: number;
  /** Whether to allow multiple files */
  multiple?: boolean;
  /**
   * Sub-folder of the field's files under their entity's folder (e.g. 'proofs'): an entity
   * file is stored at `<collection>/[<tenant>/][<owner>/][<storagePath>/]<file>`, every
   * segment known before the row is inserted: `<tenant>` for a tenant-scoped entity (the
   * current tenant), `<owner>` the row owner's id (its first owner field) when owners write the entity
   * (`describeEntity(entity).access.files`). The path `upload_<bucket>` and the bucket
   * policies check. The upload fields of an entity form (`useEntityForm` `formId` +
   * `UploadProvider formId`) build it; segments are letters, digits, `.`, `_`, `-`.
   */
  storagePath?: string;
  /**
   * Bucket of the field's files (Supabase). Default: `DEFAULT_UPLOAD_BUCKET` ('uploads'),
   * or `DEFAULT_PRIVATE_UPLOAD_BUCKET` ('private') for private files. The upload goes there
   * and `dn generate sql` writes that bucket (public or private), its limits and its storage
   * policies from the field: the entity is the one place that names it. Firebase Storage
   * has one bucket per project: setting it there throws.
   */
  bucket?: string;
}

/** Metadata shared by public and private file assets */
interface FileAssetMeta {
  /** Original filename */
  filename: string;
  /** File size in bytes */
  size: number;
  /** MIME type (e.g., 'application/pdf') */
  mimeType?: string;
  /** ISO timestamp when uploaded */
  uploadedAt?: string;
}

/**
 * Public uploaded file: a permanent download URL, readable by anyone who has it.
 *
 * @version 0.1.0
 * @since 0.3.10
 * @author AMBROISE PARK Consulting
 */
export interface PublicFileAsset extends FileAssetMeta {
  /** Download URL for the file */
  url: string;
  /** Discriminant: absent on public files */
  private?: never;
}

/**
 * Private uploaded file (field `options.fieldSpecific.private: true`): the storage path
 * within the field's private bucket, no URL and no bucket (the field names it,
 * `fieldSpecific.bucket`). Read through a short-lived signed URL
 * (`IStorageAdapter.getSignedUrl`), issued by the backend to authorized users only.
 *
 * @version 0.1.0
 * @since 0.3.10
 * @author AMBROISE PARK Consulting
 */
export interface PrivateFileAsset extends FileAssetMeta {
  /** Marks the file as private (stored in a private bucket) */
  private: true;
  /**
   * Storage path within the field's private bucket, no bucket prefix:
   * `<collection>/[<tenant>/][<owner>/][<storagePath>/]<name>`
   */
  path: string;
  /** Discriminant: a private file has no permanent URL */
  url?: never;
}

/**
 * FileAsset type for generic file uploads (documents, any files): public
 * ({@link PublicFileAsset}, `url`) or private ({@link PrivateFileAsset}, `path`).
 * Narrow on `asset.private`. Used by FileFieldComponent and DocumentFieldComponent.
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type FileAsset = PublicFileAsset | PrivateFileAsset;

/** `mimeType` / `uploadedAt` as stored (value schema: nullish) */
interface StoredFileAssetMeta {
  /** MIME type (e.g., 'application/pdf') */
  mimeType?: string | null;
  /** ISO timestamp when uploaded */
  uploadedAt?: string | null;
}

/**
 * Stored file value of `file` / `document` fields: a {@link FileAsset} (public or
 * private) whose `mimeType` and `uploadedAt` may be `null` in stored data (value
 * schema: nullish).
 *
 * @version 0.2.0
 * @since 0.2.5
 * @author AMBROISE PARK Consulting
 */
export type StoredFileAsset =
  | (Omit<PublicFileAsset, 'mimeType' | 'uploadedAt'> & StoredFileAssetMeta)
  | (Omit<PrivateFileAsset, 'mimeType' | 'uploadedAt'> & StoredFileAssetMeta);

/**
 * Maps field types to their corresponding TypeScript types: the presence-free value
 * of a field of that type with no options (null / required are applied per operation,
 * see `InferEntityRow`, `CreateInput`). One key per built-in type (`FIELD_TYPES`),
 * same values as the runtime table `BUILTIN_VALUES` (`@donotdev/schemas`), proven by
 * the value corpus of `fieldSemantics.parity.test.ts`. Static options and string
 * switches refine it per field (`BuiltinValueOf`).
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type FieldTypeToValue = {
  address: {
    formatted_address: string;
    latitude: number;
    longitude: number;
    [key: string]: any;
  };
  array: any[];
  avatar: string;
  badge: string;
  boolean: boolean;
  checkbox: boolean;
  combobox: string | number;
  color: string;
  currency: number;
  date: string;
  'datetime-local': string;
  document: StoredFileAsset;
  documents: StoredFileAsset[];
  duration: number;
  email: string;
  'field-array': Record<string, unknown>[];
  file: StoredFileAsset;
  files: StoredFileAsset[];
  gdprConsent:
    | false
    | {
        gdprConsent: true;
        gdprConsentDate?: string;
        gdprConsentVersion?: string;
      };
  geopoint: { lat: number; lng: number };
  hidden: string;
  iban: string;
  image: string | Picture;
  images: (string | Picture)[];
  map: Record<string, any>;
  month: string;
  multiselect: string[];
  number: number;
  price: {
    amount: number;
    currency?: string;
    vatIncluded?: boolean;
    discountPercent?: number;
  };
  password: string;
  radio: string | number;
  reference: string;
  range: number;
  rating: number;
  reset: never;
  richtext: string;
  select: string | number;
  submit: never;
  tel: string;
  text: string;
  textarea: string;
  time: string;
  timestamp: string;
  switch: boolean;
  url: string;
  vector: number[];
  week: string;
  year: number;
};

/**
 * Value a field component receives (`value` / `onChange` props) for a field type:
 * the stored value ({@link FieldTypeToValue}); action buttons (`submit`, `reset`)
 * store nothing (`never`) and receive `undefined`; custom types `unknown`.
 * @template T - The field type
 *
 * @version 0.2.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type ValueTypeForField<T extends string> = T extends 'submit' | 'reset'
  ? undefined
  : T extends keyof FieldTypeToValue
    ? FieldTypeToValue[T]
    : unknown;

/**
 * Any valid field value - includes built-in types plus custom registered types
 * Uses `unknown` since consumers can register custom field types via RegisterFieldType
 */
export type AnyFieldValue = unknown;

/**
 * Entity record type - a record where values are valid field values
 * Accepts unknown since consumers can register custom field types
 */
export type EntityRecord = Record<string, AnyFieldValue>;

/**
 * Enhanced validation rules with type checking
 * @template T - The field type
 *
 * @example
 * ```typescript
 * // Select field with dropdown options
 * validation: {
 *   required: true,
 *   options: [
 *     { value: 'active', label: 'Active' },
 *     { value: 'inactive', label: 'Inactive' }
 *   ]
 * }
 *
 * // Text field with length validation
 * validation: {
 *   required: true,
 *   minLength: 3,
 *   maxLength: 100
 * }
 *
 * // Number field with range validation
 * validation: {
 *   required: true,
 *   min: 0,
 *   max: 1000
 * }
 * ```
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface ValidationRules<T extends string = FieldType> {
  /** Whether the field is required */
  required?: boolean;

  /** Minimum value (for number fields) */
  min?: T extends 'number' | 'range' | 'year' ? number : never;

  /** Maximum value (for number fields) */
  max?: T extends 'number' | 'range' | 'year' ? number : never;

  /** Minimum length (for text fields) */
  minLength?: T extends
    | 'text'
    | 'textarea'
    | 'password'
    | 'email'
    | 'url'
    | 'tel'
    | 'iban'
    ? number
    : never;

  /** Maximum length (for text fields) */
  maxLength?: T extends
    | 'text'
    | 'textarea'
    | 'password'
    | 'email'
    | 'url'
    | 'tel'
    | 'iban'
    ? number
    : never;

  /** Regex pattern (for text fields) */
  pattern?: T extends
    | 'text'
    | 'textarea'
    | 'password'
    | 'email'
    | 'url'
    | 'tel'
    | 'iban'
    ? string
    : never;

  /**
   * Options for select, multiselect, and radio fields.
   * Can be:
   * - An array of option objects
   * - A function that returns an array (receives form values for dynamic options)
   *
   * For year fields, use `type: 'year'`:
   * ```typescript
   * year: {
   *   type: 'year',
   *   visibility: 'guest',
   *   validation: {
   *     required: true,
   *     min: 1900,  // Optional: defaults to 1900
   *     max: 2100   // Optional: defaults to current year + 10
   *   }
   * }
   * ```
   *
   * @example
   * ```typescript
   * // Static array
   * options: [
   *   { value: 'active', label: 'Active' },
   *   { value: 'inactive', label: 'Inactive' }
   * ]
   *
   * // Dynamic function (depends on other field values)
   * options: (formValues) => {
   *   return getModelsForMake(formValues.make);
   * }
   * ```
   */
  options?: T extends 'select' | 'multiselect' | 'radio' | 'combobox'
    ?
        | Array<FieldOption>
        | ((formValues?: Record<string, any>) => Array<FieldOption>)
    : never;

  /**
   * Referenced collection. Any field type, custom ones included: the value is then
   * the id (non-empty string) of a document of that collection, unless
   * `validation.schema` says otherwise.
   */
  reference?: string;

  /**
   * Custom Valibot schema for this field
   *
   * When provided, this schema is used directly instead of the registry lookup.
   * This makes the entity the single source of truth for custom field schemas,
   * working everywhere (client + server) without separate registrations.
   *
   * @example
   * ```typescript
   * repairs: {
   *   type: 'repairOperations',
   *   visibility: 'admin',
   *   validation: {
   *     schema: v.array(v.object({
   *       operation: v.string(),
   *       cost: v.number()
   *     }))
   *   }
   * }
   * ```
   */
  schema?: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>;
}

/**
 * Form step configuration for multi-step forms
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface FormStep {
  /** Step title displayed in navigation */
  title: string;

  /** Step description (optional) */
  description?: string;

  /** Fields to include in this step */
  fields: string[];

  /** Whether this step is required */
  required?: boolean;

  /** Custom validation for this step */
  validation?: {
    /** Custom validation function */
    validate?: (data: any) => boolean | string;
    /** Error message if validation fails */
    message?: string;
  };
}

/**
 * Condition for dynamic field visibility
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface FieldCondition {
  /** Field name to check */
  field: string;

  /** Comparison operator */
  operator:
    | 'equals'
    | 'not-equals'
    | 'contains'
    | 'greater-than'
    | 'less-than'
    | 'exists'
    | 'not-exists';

  /** Value to compare against */
  value?: any;

  /** For complex conditions, use a function */
  evaluate?: (formData: any) => boolean;
}

/**
 * Dynamic form rule for showing/hiding fields
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface DynamicFormRule {
  /** Condition that triggers this rule */
  condition: FieldCondition | FieldCondition[];

  /** Fields to show when condition is met */
  showFields?: string[];

  /** Fields to hide when condition is met */
  hideFields?: string[];

  /** Fields to disable when condition is met */
  disableFields?: string[];

  /** Fields to enable when condition is met */
  enableFields?: string[];
}

/**
 * Form configuration for advanced form features
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface FormConfig {
  /** Form type */
  type?: 'single' | 'multi-step' | 'dynamic' | 'wizard';

  /** Steps for multi-step forms */
  steps?: FormStep[];

  /** Dynamic field rules */
  rules?: DynamicFormRule[];

  /** Whether to persist form state (auto-save drafts) */
  persist?: boolean;

  /** Persistence configuration */
  persistence?: {
    /** Storage key prefix */
    key?: string;
    /** Auto-save interval in milliseconds */
    autoSaveInterval?: number;
    /** Whether to show save indicator */
    showSaveIndicator?: boolean;
  };

  /** Form layout configuration */
  layout?: {
    /** Number of columns for field layout */
    columns?: 1 | 2 | 3;
    /** Whether to show field labels */
    showLabels?: boolean;
    /** Whether to show field hints */
    showHints?: boolean;
    /** Custom CSS classes */
    className?: string;
  };

  /** Form behavior configuration */
  behavior?: {
    /** Whether to show progress indicator */
    showProgress?: boolean;
    /** Whether to allow step navigation */
    allowStepNavigation?: boolean;
    /** Whether to validate on step change */
    validateOnStepChange?: boolean;
    /** Whether to show step numbers */
    showStepNumbers?: boolean;
  };
}

/**
 * Definition of a single entity field
 * @template T - The field type for type-safe validation and value inference
 *
 * @example
 * ```typescript
 * // Text field - TypeScript knows value is string
 * name: {
 *   type: 'text',
 *   visibility: 'user',
 *   validation: { required: true, minLength: 3 }
 * }
 *
 * // Select field with dropdown options
 * status: {
 *   type: 'select',
 *   visibility: 'user',
 *   validation: {
 *     required: true,
 *     options: [
 *       { value: 'active', label: 'Active' },
 *       { value: 'inactive', label: 'Inactive' }
 *     ]
 *   }
 * }
 * ```
 *
 * **Note:** For `select`, `multiselect`, and `radio` fields, dropdown options must be defined in `validation.options` as an array of `{ value: string, label: string }` objects.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface EntityField<T extends string = FieldType> {
  /** Field identifier - required for form binding */
  name: string;

  /** The field type, which determines the UI component and validation */
  type: T;

  /**
   * Who can SEE this field ({@link FieldVisibility})
   * - 'guest': Everyone (even unauthenticated)
   * - 'user': Authenticated users only (users see both guest and user fields)
   * - 'admin': Admins only
   * - 'owner': The row's owners (and admins)
   * - 'technical': Internal/system fields (shown as read-only in edit forms)
   * - 'hidden': Never shown in UI, only exists in DB (passwords, tokens, API keys)
   * - an audience rule or list of rules: e.g. `{ tier: 'pro' }`, `{ tenantRole: true }`
   */
  visibility: FieldVisibility;

  /**
   * Who can MODIFY this field
   * - true: Anyone who can see the field (default)
   * - false: Nobody (read-only display)
   * - 'admin': Only admins can edit
   * - 'create-only': Editable on create, read-only after
   * - 'generated' / 'computed': see {@link Editable}
   * - an audience rule or list of rules ({@link AudienceRule})
   */
  editable?: Editable;

  /** Validation rules for this field. For select/multiselect/radio fields, include `options` array here. */
  validation?: ValidationRules<T>;

  /**
   * Translated field (types: text, textarea, richtext, field-array).
   * The field keeps the default language; the other languages live in the companion
   * field `<name>I18n` (`{ en: '…', de: '…' }`, Supabase column `<name>_i18n jsonb`).
   * `useCrudDoc`, `useCrudList` and `useCrudCardList` return the current language,
   * falling back to the default-language value when a translation is missing or empty.
   * Edit forms read with `translate: false` so they never save a translation as the
   * default-language value.
   *
   * @since 0.2.3
   */
  i18n?: boolean;

  /** Display label for the field */
  label: string;

  /**
   * Help text (translation key of the entity namespace). Entity forms show an (i) after
   * the label: hover or focus shows the text, a tap pins it on touch screens. Opt-in:
   * no `hint`, no (i). Fields with a floating label show it (not yet checkbox, switch,
   * radio, rating, range and upload fields).
   */
  hint?: string;

  /** Field dependencies for dynamic forms */
  dependsOn?: {
    /** Field name this field depends on */
    field: string;
    /** Value that should trigger this field to show */
    value?: ValueTypeForField<FieldType>;
    /** Custom condition function */
    condition?: (formData: Record<string, unknown>) => boolean;
  };

  /** Field grouping for layout */
  group?: {
    /** Group name */
    name: string;
    /** Group title */
    title?: string;
    /** Group description */
    description?: string;
    /** Whether group is collapsible */
    collapsible?: boolean;
    /** Whether group is collapsed by default */
    collapsed?: boolean;
  };

  /**
   * Form row: fields with the same `row.name`, declared one after the other, share one
   * line in entity forms (`EntityFormRenderer`), e.g. postal code + city. Each takes
   * `row.grow` shares of the line (CSS `fr`, default 1); on phones they stack. A field
   * hidden by its `conditions` leaves its share to the others. `defineEntity` throws when
   * the fields of a row are not consecutive or `grow` is not a positive number.
   *
   * @example
   * ```typescript
   * postalCode: { ..., row: { name: 'city', grow: 1 } },
   * city: { ..., row: { name: 'city', grow: 2 } },
   * ```
   *
   * @since 0.3.10
   */
  row?: {
    /** Row name, shared by the fields of the row */
    name: string;
    /** Share of the line (CSS `fr`), relative to the row's other fields @default 1 */
    grow?: number;
  };

  /**
   * Dynamic conditions for field behavior based on other field values.
   * Controls visibility, disabled, required, and readonly states of the rendered
   * field. Display only: form validation uses the field's static `validation`, so a
   * conditionally hidden field must not be `required` unless its value is supplied
   * (e.g. through the form's `defaultValues`).
   *
   * @example
   * ```typescript
   * conditions: {
   *   visible: when('productType').equals('car'),
   *   required: when('productType').equals('car'),
   * }
   * ```
   */
  conditions?: ConditionalBehavior;

  /** UI-specific configuration for field rendering */
  options?: UIFieldOptions<T>;

  /**
   * The value of a field of another entity, copied into this one and kept in sync by the
   * backend: `of` names a reference field of this entity, `field` a field of the entity it
   * references (one hop). Read conditions (`access.readWhen`) and owner fields
   * (`ownership.ownerFields`) may name it, so a rule on the parent is a rule on the row's own
   * fields. Nobody writes it (write class `never`: the backend refuses a client value below
   * admin and overwrites any other); give it the source's type, no `editable`, and a
   * visibility no wider than the source's. A missing parent leaves it empty. Supabase keeps it
   * in the same transaction as the parent write (generated triggers); refused on Firebase.
   *
   * @example
   * ```typescript
   * brandStatus: { name: 'brandStatus', label: 'fields.brandStatus', type: 'text', visibility: 'guest',
   *   mirror: { of: 'brandId', field: 'status' } },
   * ```
   *
   * @since 0.3.16
   */
  mirror?: EntityFieldMirror;

  /**
   * Filter behaviour of the field (`EntityFilters`, `applyFilters`, `matchesFilter`).
   *
   * @example
   * ```typescript
   * // skinTypes: ['all'] means "suits every skin type"
   * skinTypes: { type: 'multiselect', filter: { wildcard: 'all' }, ... }
   * ```
   *
   * @since 0.3.0
   */
  filter?: FieldFilterConfig;
}

/**
 * Mirror of an entity field ({@link EntityField.mirror}): the value of `field` in the row the
 * reference field `of` points to.
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */
export interface EntityFieldMirror {
  /** Reference field of this entity (its `validation.reference` names the source collection) */
  of: string;
  /** Field of the referenced entity whose value is copied */
  field: string;
}

/**
 * Filter behaviour of an entity field ({@link EntityField.filter}).
 *
 * @version 0.1.0
 * @since 0.3.0
 * @author AMBROISE PARK Consulting
 */
export interface FieldFilterConfig {
  /**
   * Stored value meaning "matches every option" (e.g. `'all'` in a `skinTypes` array).
   * `EntityFilters` does not offer it as a choice; a row holding it (as its value, or
   * in its array), or with no value, matches any selected option of a select, multiselect
   * or reference filter and counts as available for every option.
   */
  wildcard?: string;
}

/**
 * Base fields that all entities should have
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface BaseEntityFields {
  /** Unique identifier for the entity */
  id: EntityField<'text'>;

  /** When the entity was created */
  createdAt: EntityField<'timestamp'>;

  /** When the entity was last updated */
  updatedAt: EntityField<'timestamp'>;

  /** Who created the entity */
  createdById: EntityField<'reference'>;

  /** Who last updated the entity */
  updatedById: EntityField<'reference'>;

  /**
   * Publication status for draft/publish/delete workflow
   * - 'draft': Document is incomplete, hidden from non-admin
   * - 'available': Document is published and visible (default)
   * - 'deleted': Soft-deleted, hidden from non-admin
   * - Consumer can extend with additional statuses (e.g., 'reserved', 'sold')
   */
  status: EntityField<'select'>;
}

/**
 * Consumer `fields` merged with {@link BaseEntityFields} — same keys {@link defineEntity}
 * returns, widened base fields. The literal result type of `defineEntity` (literal base
 * fields, merged status options, scope field) is `DefinedEntityFields` (`@donotdev/schemas`).
 *
 * @version 0.1.0
 * @since 0.2.0
 */
export type MergedEntityFieldMap<F extends Record<string, EntityField>> = F &
  BaseEntityFields;

/**
 * Merged field map with `readonly` stripped from keys — improves assignability of
 * `defineEntity` results to widened {@link AnyEntity} props.
 *
 * @version 0.1.0
 * @since 0.2.0
 */
export type MutableMergedEntityFieldMap<F extends Record<string, EntityField>> =
  {
    -readonly [K in keyof MergedEntityFieldMap<F>]: MergedEntityFieldMap<F>[K];
  };

/**
 * Default merged field map when an entity is not parameterized with a literal field map.
 *
 * @version 0.1.0
 * @since 0.2.0
 */
export type EntityFieldMapDefault = Record<string, EntityField> &
  BaseEntityFields;

// `EntityRowFromFields` (stored row from the descriptor): `./fieldSemantics.ts`

/**
 * Unique key constraint definition for entity deduplication
 * Enables automatic checking for duplicates on create/update operations
 *
 * @example
 * ```typescript
 * // Single field unique key with findOrCreate
 * uniqueKeys: [{ fields: ['email'], findOrCreate: true }]
 *
 * // Composite unique key
 * uniqueKeys: [{ fields: ['vin', 'make'], skipForDrafts: true }]
 *
 * // Multiple keys (OR logic - either can identify)
 * uniqueKeys: [
 *   { fields: ['email'], findOrCreate: true },
 *   { fields: ['phone'], findOrCreate: true }
 * ]
 * ```
 *
 * @version 0.1.0
 * @since 0.0.5
 * @author AMBROISE PARK Consulting
 */
export interface UniqueKeyDefinition {
  /** Field names that together form the unique key (single or composite) */
  fields: string[];

  /** Custom error message when duplicate is found */
  errorMessage?: string;

  /** Skip validation for draft documents (default: false) */
  skipForDrafts?: boolean;

  /**
   * Return existing document instead of throwing error on duplicate (default: false)
   * When true, create operations will return the existing document if a match is found
   */
  findOrCreate?: boolean;
}

/**
 * SOC2 security configuration for an entity.
 * Zero-config path: omit this entirely for MVP — add it when going to production/SOC2 audit.
 *
 * When a `SecurityContext` is passed to `CrudService`, these options control:
 * - Which fields are encrypted at rest (PII)
 * - Whether CRUD mutations are audit-logged (default: true)
 * - Entity-level rate limit overrides
 * - MFA requirement for a given role tier
 * - Data retention for automated purge scheduling
 *
 * @example
 * ```typescript
 * security: {
 *   piiFields: ['email', 'phone', 'ssn'],
 *   requireMfa: 'admin',
 *   retention: { days: 365 },
 * }
 * ```
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface SecurityEntityConfig {
  /**
   * Field names to encrypt at rest using AES-256-GCM.
   * Requires `piiSecret` in `DndevSecurityConfig`.
   * Only string field values are encrypted; other types are skipped silently.
   */
  piiFields?: string[];
  /**
   * Whether to emit audit log entries for all CRUD mutations on this entity.
   * @default true (when SecurityContext is provided)
   */
  auditLog?: boolean;
  /**
   * Override rate limits for this entity (uses global defaults if omitted).
   */
  rateLimit?: {
    writes?: number;
    reads?: number;
    windowSeconds?: number;
  };
  /**
   * Enforce MFA for users at or above this role attempting mutations.
   * The adapter must verify MFA status from the auth token/session.
   */
  requireMfa?: UserRole;
  /**
   * Data retention policy — documents older than `days` are flagged for purge.
   * Integrate with `PrivacyManager.shouldPurge()` in a scheduled function.
   */
  retention?: { days: number };
}

/**
 * Multi-tenancy scope configuration for entities
 * Enables automatic scoping of data by tenant/company/workspace
 *
 * @example
 * ```typescript
 * const clientEntity = defineEntity({
 *   name: 'Client',
 *   collection: 'clients',
 *   scope: { field: 'companyId', provider: 'company' },
 *   fields: { ... } // No need to manually define companyId
 * });
 * ```
 *
 * @version 0.1.0
 * @since 0.0.4
 * @author AMBROISE PARK Consulting
 */
export interface ScopeConfig {
  /**
   * Field name that stores the tenant id (e.g., 'companyId', 'tenantId', 'workspaceId')
   * Added to the entity with type 'reference', unless the entity declares the field itself (a
   * tenant id stored as text): then the declared field is kept, required and create-only.
   * Below admin, a caller
   * reads and writes only rows whose tenant is one of their memberships (the framework
   * membership entity) or, for a site visitor, the site key's tenant; enforced by the
   * adapter, server side.
   */
  field: string;

  /**
   * Name of the scope provider registered with registerScopeProvider()
   * The provider function returns the current scope ID from app state: the client's choice
   * of the tenant it works in (filled in on create, filtered on lists). The server never
   * trusts it: the memberships decide.
   * @example 'company', 'tenant', 'workspace'
   */
  provider: string;

  /**
   * Collection being referenced (optional, defaults to field name without 'Id' suffix + 's')
   * @example 'companies' for field 'companyId'
   */
  collection?: string;
}

/**
 * Slot-based card layout for listCardFields.
 * Maps entity field names to card slots (title, subtitle, content, footer).
 */
export interface ListCardLayout {
  /** Fields rendered as the card title (joined with titleSeparator) */
  title?: string[];
  /**
   * Separator used to join multiple title field values.
   * @default ' '
   * @example `titleSeparator: ' - '` → "Paris 20e arr. - 20m²"
   */
  titleSeparator?: string;
  /** Fields rendered as the card subtitle */
  subtitle?: string[];
  /** Fields rendered in the card body (supports images) */
  content?: string[];
  /** Fields rendered in the card footer */
  footer?: string[];
}

/**
 * schema.org `ItemAvailability` member (https://schema.org/ItemAvailability).
 *
 * @version 0.1.0
 * @since 0.2.3
 */
export type SchemaOrgAvailability =
  | 'BackOrder'
  | 'Discontinued'
  | 'InStock'
  | 'InStoreOnly'
  | 'LimitedAvailability'
  | 'MadeToOrder'
  | 'OnlineOnly'
  | 'OutOfStock'
  | 'PreOrder'
  | 'PreSale'
  | 'Reserved'
  | 'SoldOut';

/**
 * Entity-level SEO options (`deriveEntitySeo`: Next entity page metadata, llms.txt).
 * By default the title and description come from the card fields (`listCardFields`),
 * formatted like the card shows them; these options override that.
 *
 * @version 0.1.0
 * @since 0.2.3
 */
export interface EntitySeoConfig {
  /**
   * Record title (no site name). Return `null` to have no title.
   * Replaces the `listCardFields.title` text.
   */
  title?: (
    item: Record<string, unknown>,
    t: (key: string, options?: Record<string, unknown>) => string
  ) => string | null;
  /**
   * Plain-text description (truncated to 160 characters). Return `null` to have none.
   * Replaces the long-text / card subtitle and content text.
   */
  description?: (
    item: Record<string, unknown>,
    t: (key: string, options?: Record<string, unknown>) => string
  ) => string | null;
  /**
   * schema.org availability of the Product offer, by record `status`. Merged over the
   * base mapping `{ available: 'InStock' }`. A status without a mapping emits no
   * `availability`. Read from the record the page renders: needs a guest-visible `status`
   * field (the base `status` is `visibility: 'admin'`, so crawlers get none without it).
   *
   * @example `{ promoted: 'InStock', reserved: 'SoldOut', signed: 'SoldOut' }`
   */
  availability?: Readonly<Record<string, SchemaOrgAvailability>>;
}

/**
 * Definition of a business entity without base fields
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface BusinessEntity<
  out F extends Record<string, EntityField> = Record<string, EntityField>,
> {
  /** Name of the entity */
  name: string;

  /** Firestore collection name */
  collection: string;

  /**
   * i18n namespace for translations (defaults to `entity-${name.toLowerCase()}`)
   * @example "entity-car", "entity-product"
   * @default `entity-${name.toLowerCase()}`
   */
  namespace?: string;

  /**
   * Multi-tenancy scope configuration (optional)
   * When set, the scope field is auto-added and CRUD operations auto-inject/filter by scope
   *
   * @example
   * ```typescript
   * scope: { field: 'companyId', provider: 'company' }
   * ```
   */
  scope?: ScopeConfig;

  /**
   * Stakeholder ownership configuration (optional).
   * When set, drives Firestore rule condition (read/update), list/listCard query constraints,
   * and visibility: 'owner' field masking. Use for marketplace-style entities (e.g. schedules:
   * public when available, private to partner/customer when booked).
   *
   * @example
   * ```typescript
   * ownership: {
   *   ownerFields: ['providerId', 'customerId'],
   *   publicCondition: [{ field: 'status', op: '==', value: 'available' }],
   * }
   * ```
   */
  ownership?: EntityOwnershipConfig;

  /** Field definitions - name and label are required */
  fields: F;

  /** Form configuration for advanced forms */
  form?: FormConfig;

  /**
   * Fields to include in admin list responses (optional).
   * Used by EntityList for optimized admin table queries.
   * If not specified, all visible fields are returned.
   * 'id' is always included automatically.
   *
   * @example
   * ```typescript
   * listFields: ['id', 'make', 'model', 'status', 'createdAt']
   * ```
   */
  listFields?: string[];

  /**
   * Fields to include in public card list responses.
   * Accepts a flat array (auto-layout) or a slot-based `ListCardLayout` object.
   *
   * Each field value is formatted via `formatValue()` using its registered display formatter.
   * For `'number'` fields, use `unit` and `suffix` field options for rich display — no custom
   * type needed:
   * - `unit: 'm²'` → "20m²" (appended directly, no space)
   * - `suffix: 'fields.rent_suffix'` → "700€ charges comprises" (i18n key, space-separated)
   *
   * Use `titleSeparator` in `ListCardLayout` to control how multiple title fields are joined
   * (default `' '`).
   *
   * @example
   * ```typescript
   * // Flat — auto-slots first field as title, rest as content
   * listCardFields: ['images', 'make', 'price', 'year']
   *
   * // Slot-based — explicit card layout with separator
   * listCardFields: {
   *   titleSeparator: ' - ',
   *   title: ['district_code', 'size'],   // e.g. "Paris 20e arr. - 20m²"
   *   subtitle: ['rent'],                  // e.g. "700€ charges comprises"
   *   content: ['pictures', 'nearby_stations'],
   * }
   * ```
   */
  listCardFields?: string[] | ListCardLayout;

  /**
   * Entity-level access control configuration: the audience of each CRUD operation
   * ({@link Audience}: a role shorthand, a rule, or a list of rules).
   * Role hierarchy: guest (0) < user (1) < admin (2) < super (3)
   *
   * Defaults (via defineEntity):
   * - read: 'guest' (public read, field visibility handles sensitive data)
   * - create/update/delete: 'admin'
   *
   * @example
   * ```typescript
   * // Public inquiry form
   * access: { create: 'guest', read: 'admin' }
   *
   * // Members-only content
   * access: { read: 'user' }
   *
   * // Pro-tier content
   * access: { read: { tier: 'pro' } }
   * ```
   */
  access?: EntityAccessConfig;

  /**
   * Database-enforced rate limits ({@link EntityRateLimitConfig}): `create` caps the rows
   * one caller (signed-in user, else client IP) creates per window. Supabase only (a
   * generated trigger on `public.rate_limit_check`); not enforced on Firestore. Distinct
   * from `security.rateLimit` (the `SecurityContext` limits of server CRUD functions).
   * Validated by `defineEntity` (positive integers).
   *
   * @example
   * ```typescript
   * // Guest form: at most 5 submissions per caller per 10 minutes
   * access: { create: 'guest', read: 'admin' },
   * rateLimit: { create: { max: 5, windowSeconds: 600 } },
   * ```
   */
  rateLimit?: EntityRateLimitConfig;

  /**
   * Unique key constraints for deduplication
   * Checked during create/update operations (server CRUD functions) and, on Supabase,
   * enforced by the database: `dn generate sql` emits one unique index per entry with the
   * same rules (text compared case-insensitively, a key with an empty or null value not
   * checked, a soft-deleted row (`REMOVED_STATUS`) never counted, drafts left out with
   * `skipForDrafts`). A duplicate is an
   * `already-exists` error (Postgres `23505` mapped by the Supabase CRUD adapter).
   *
   * - Single field: `[{ fields: ['email'] }]`
   * - Composite: `[{ fields: ['vin', 'make'] }]`
   * - Multiple keys (OR): `[{ fields: ['email'] }, { fields: ['phone'] }]`
   *
   * @example
   * ```typescript
   * // Customer: email OR phone identifies (findOrCreate behavior)
   * uniqueKeys: [
   *   { fields: ['email'], findOrCreate: true },
   *   { fields: ['phone'], findOrCreate: true }
   * ]
   *
   * // Car: VIN is unique, skip for drafts
   * uniqueKeys: [{ fields: ['vin'], skipForDrafts: true }]
   * ```
   */
  uniqueKeys?: UniqueKeyDefinition[];

  /**
   * Extra SQL for Supabase/Postgres, written by `dn generate sql` right after this entity's
   * table, columns, CHECK constraints and generated row policies: custom policies,
   * `SECURITY DEFINER` functions, grants, views. Lets a framework feature package ship an
   * entity together with the SQL it needs; an app turns the feature on by including the
   * entity (see CRUD_AND_ENTITIES.md, "Entity-carried SQL").
   *
   * **Must be re-runnable** (the generator output is idempotent, and `dn setup supabase`
   * or `dn generate sql --only` may replay it): `CREATE OR REPLACE FUNCTION`,
   * `DROP POLICY IF EXISTS` + `CREATE POLICY`, `CREATE INDEX IF NOT EXISTS`, `GRANT`.
   * Emitted verbatim: the generator does not parse or validate it.
   *
   * Ignored by Firestore rules generation and by the CRUD runtime. `defineEntity` passes it
   * through unchanged and throws when it is present and not a string.
   *
   * @example
   * ```typescript
   * sql: `
   * DROP POLICY IF EXISTS "chat_turns_owner" ON "chat_turns";
   * CREATE POLICY "chat_turns_owner" ON "chat_turns"
   *   FOR SELECT USING (created_by_id = auth.uid());
   * `
   * ```
   */
  sql?: string;

  /**
   * Read-only view entity: the SELECT its rows come from (`select … from …`, Postgres SQL like
   * {@link sql}). CRUD reads it like any entity (lists, records, hooks, filters, sort); every
   * write is refused (the client adapters, the CRUD service, the database). The view holds no
   * rules of its own: the rules of the tables it selects from apply to each caller (Supabase:
   * `WITH (security_invoker = true)`, one plain `GRANT SELECT`). The SELECT returns `id` and
   * `status` and one column per field (snake_case).
   *
   * `defineEntity` requires `access.read` (the strictest read audience of what it selects:
   * the generator checks it against the base tables) and refuses `access.create` / `update` /
   * `delete` (set to `'server'`: no caller writes), `ownership`, `scope`, `uniqueKeys`,
   * `rateLimit` and `access.readWhen` (rules a view cannot hold). Backends that cannot serve a
   * declared query (Firebase) refuse the entity at deploy (`unenforceable`, rule `view`).
   *
   * @example
   * ```typescript
   * defineEntity({
   *   name: 'ProductPriceNow',
   *   collection: 'product_price_now',
   *   view: `select p.id, p.status, p.price * (1 - coalesce(d.rate, 0)) as price_now
   *          from products p left join discounts d on d.product_id = p.id and d.ends_at > now()`,
   *   access: { read: 'guest' },
   *   fields: { priceNow: { type: 'number', visibility: 'guest' } },
   * });
   * ```
   *
   * @since 0.5.0
   */
  view?: string;

  /**
   * SOC2 security configuration for this entity (optional — zero-config MVP path).
   * When a `SecurityContext` is provided to `CrudService`, these settings control
   * PII encryption, audit logging, rate limits, MFA enforcement, and retention.
   *
   * @example
   * ```typescript
   * security: {
   *   piiFields: ['email', 'phone'],
   *   requireMfa: 'admin',
   *   retention: { days: 365 },
   * }
   * ```
   */
  security?: SecurityEntityConfig;

  /**
   * Client-side search config for `useCrudList`/`useCrudCardList` `searchQuery` option.
   * If omitted, all text-like visible fields are searched automatically.
   *
   * @example
   * ```typescript
   * search: { fields: ['name', 'description', 'sku'] }
   * ```
   */
  search?: { fields?: string[] };

  /**
   * Default client-side sort for list hooks.
   * Applied when no explicit `clientSort` option is passed and no `orderBy` in `queryOptions`.
   * Pass `clientSort: null` in hook options to disable.
   *
   * @example
   * ```typescript
   * defaultSort: { field: 'createdAt', direction: 'desc' }
   * ```
   */
  defaultSort?: { field: string; direction?: 'asc' | 'desc' };

  /**
   * Fields the filters bar's sort select offers besides its defaults (newest first,
   * name A to Z / Z to A, see `EntityFilters`): each adds "<field> ascending" and
   * "<field> descending". Every name must be a field of the entity (the bar
   * throws otherwise when it renders).
   *
   * @example
   * ```typescript
   * sortFields: ['price', 'year']
   * ```
   */
  sortFields?: string[];

  /**
   * SEO overrides and schema.org availability for this entity's records.
   * Without it, the title and description are the card's text (`listCardFields`).
   *
   * @example
   * ```typescript
   * seo: {
   *   title: (item, t) => t('seo.title', { district: item.district_code }),
   *   availability: { promoted: 'InStock', reserved: 'SoldOut', signed: 'SoldOut' },
   * }
   * ```
   *
   * @since 0.2.3
   */
  seo?: EntitySeoConfig;
}

/**
 * Complete entity definition including base fields
 * Created by defineEntity() which merges defaults
 *
 * @template F - Merged field map
 * @template A - Merged access configuration
 *
 * Extends BusinessEntity but overrides optional properties to required:
 * - namespace: always computed (defaults to `entity-${name.toLowerCase()}`)
 * - access: always merged with defaults
 * - fields: includes base fields (id, createdAt, etc.)
 * - scope: preserved if provided (for multi-tenancy)
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface Entity<
  out F extends Record<string, EntityField> = EntityFieldMapDefault,
  out A extends ResolvedEntityAccess = ResolvedEntityAccess,
> extends Omit<BusinessEntity<F>, 'access' | 'namespace'> {
  /** Field definitions including base fields */
  fields: F;

  /**
   * Access configuration with defaults applied (always present after defineEntity).
   * Literal for a `defineEntity` result (`access.read` decides which row keys are
   * optional in `InferEntityRow`).
   */
  access: A;

  /** i18n namespace for translations (always present after defineEntity, defaults to `entity-${name.toLowerCase()}`) */
  namespace: string;

  /** Multi-tenancy scope configuration (preserved from BusinessEntity if provided) */
  scope?: ScopeConfig;
}

/**
 * Document row type for an entity from {@link defineEntity} — use with `useCrud`, `bulk`, and list hooks.
 *
 * @version 0.1.0
 * @since 0.2.0
 */
/**
 * Widened entity type for props and APIs that accept any `defineEntity()` result
 * without casting to default {@link Entity}.
 *
 * @version 0.1.0
 * @since 0.2.0
 */
export type AnyEntity = Entity<Record<string, EntityField>>;

/**
 * Stored row of an entity (`InferEntityData` in `@donotdev/crud`), from its descriptor
 * (`DescribeEntity`, see {@link EntityRowFromFields}): discriminated union on
 * `status`. Rows in a status that may hold an incomplete row (`INCOMPLETE_STATUSES`, `holdIncomplete`: draft, deleted) have every field `V | null`;
 * other statuses have required fields `V`, optional / conditional ones `V | null`.
 * Hidden fields are left out; keys above `access.read` are optional. Always includes
 * `id` so rows are valid for lists, keys, and `Record<string, any>`-shaped component
 * props even when `E` is the widened {@link AnyEntity} (`fields` is only a string
 * index signature: the row is then `Record<string, unknown> & { id: string }`).
 *
 * @template E - Entity from `defineEntity()`
 *
 * @example
 * ```typescript
 * type Product = InferEntityRow<typeof productEntity>;
 * function title(p: Product): string {
 *   if (p.status === 'available') return p.name; // string (required, published)
 *   return p.name ?? ''; // string | null | undefined (draft, deleted, or status not read)
 * }
 * ```
 *
 * @version 0.2.0
 * @since 0.2.0
 * @author AMBROISE PARK Consulting
 */
export type InferEntityRow<E extends AnyEntity> = EntityRowFromFields<
  E['fields'],
  E['access']['read']
> & {
  id: string;
};

/**
 * Unified metadata structure for all schemas (CRUD, Functions, etc.)
 * Consolidates different metadata patterns into one DRY interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface SchemaMetadata {
  /** Firestore collection name */
  collection: string;

  /** Entity name (for CRUD schemas) */
  entity?: string;

  /** Owner fields of the entity (`ownership.ownerFields`): owner audiences read them */
  owners?: readonly string[];

  /** Tenant field of the entity (`scope.field`): tenant audiences read it */
  scope?: string;

  /** Form configuration (for CRUD schemas) */
  form?: FormConfig;

  /** Fields that should be unique within the collection (for function validation) */
  uniqueFields?: Array<{
    field: string;
    errorMessage?: string;
  }>;

  /**
   * Unique key constraints from entity definition
   * Used by backend CRUD functions for deduplication
   */
  uniqueKeys?: UniqueKeyDefinition[];

  /**
   * SOC2 security configuration copied from the entity definition.
   * CrudService reads `security.piiFields` from here to encrypt on write and decrypt on read.
   */
  security?: SecurityEntityConfig;

  /** Custom validation function (for function validation) */
  customValidate?: (
    data: Record<string, any>,
    operation: 'create' | 'update'
  ) => Promise<void>;
}

/**
 * Unified schema type that includes DoNotDev metadata
 * @template T - The entity/data type
 *
 * Unified schema type for all DoNotDev schemas
 * Uses Valibot's BaseSchema for validation
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type dndevSchema<T> = v.BaseSchema<unknown, T, v.BaseIssue<unknown>> & {
  metadata: SchemaMetadata;
};

/**
 * Interface for database uniqueness validation
 * This abstraction allows for plugging in any database implementation
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UniqueConstraintValidator {
  /**
   * Checks if a value would cause a duplicate in a given collection
   * @param collection - The collection/table name
   * @param field - The field name to check
   * @param value - The field value to check for uniqueness
   * @param currentDocId - The current document ID (for updates)
   * @returns Whether a duplicate exists
   */
  checkDuplicate: (
    collection: string,
    field: string,
    value: any,
    currentDocId?: string
  ) => Promise<boolean>;
}

// =============================================================================
// Function Request Schemas (from functions/crud.ts)
// =============================================================================

/**
 * Schema for creating an entity
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const createEntitySchema = v.object({
  collection: v.pipe(v.string(), v.minLength(1, 'Collection name is required')),
  data: v.record(v.string(), v.unknown()),
  idempotencyKey: v.optional(v.string()),
});

/**
 * Schema for getting an entity
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const getEntitySchema = v.object({
  collection: v.pipe(v.string(), v.minLength(1, 'Collection name is required')),
  id: v.pipe(v.string(), v.minLength(1, 'Entity ID is required')),
});

/**
 * Schema for updating an entity
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const updateEntitySchema = v.object({
  collection: v.pipe(v.string(), v.minLength(1, 'Collection name is required')),
  id: v.pipe(v.string(), v.minLength(1, 'Entity ID is required')),
  data: v.record(v.string(), v.unknown()),
  merge: v.optional(v.boolean(), false),
});

/**
 * Schema for deleting an entity
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const deleteEntitySchema = v.object({
  collection: v.pipe(v.string(), v.minLength(1, 'Collection name is required')),
  id: v.pipe(v.string(), v.minLength(1, 'Entity ID is required')),
});

/**
 * Schema for listing entities.
 *
 * Default limit is **1000** (server-enforced max: 1000).
 * For collections larger than 1000 items, use server-side pagination
 * (`pagination='server'` on EntityList, or cursor-based `startAfter` in hooks).
 *
 * @example
 * // Fetch up to 1000 items (default)
 * { collection: 'products' }
 *
 * @example
 * // Fetch 200 items
 * { collection: 'products', limit: 200 }
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const listEntitiesSchema = v.object({
  collection: v.pipe(v.string(), v.minLength(1, 'Collection name is required')),
  limit: v.optional(v.pipe(v.number(), v.minValue(1), v.maxValue(1000)), 1000),
  offset: v.optional(v.pipe(v.number(), v.minValue(0)), 0),
  orderBy: v.optional(v.string()),
  orderDirection: v.optional(v.picklist(['asc', 'desc']), 'desc'),
  where: v.optional(
    v.array(
      v.object({
        field: v.string(),
        operator: v.picklist([
          '==',
          '!=',
          '<',
          '<=',
          '>',
          '>=',
          'array-contains',
          'in',
          'not-in',
          'contains',
        ]),
        value: v.unknown(),
      })
    )
  ),
});

// =============================================================================
// Function Request/Response Types (from functions/crud.ts)
// =============================================================================

/**
 * Create entity request type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type CreateEntityRequest = v.InferOutput<typeof createEntitySchema>;

/**
 * Get entity request type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type GetEntityRequest = v.InferOutput<typeof getEntitySchema>;

/**
 * Update entity request type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type UpdateEntityRequest = v.InferOutput<typeof updateEntitySchema>;

/**
 * Delete entity request type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type DeleteEntityRequest = v.InferOutput<typeof deleteEntitySchema>;

/**
 * List entities request type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type ListEntitiesRequest = v.InferOutput<typeof listEntitiesSchema>;

/**
 * Create entity response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface CreateEntityResponse {
  success: boolean;
  id: string;
  data: Record<string, any>;
}

/**
 * Get entity response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface GetEntityResponse {
  success: boolean;
  data: Record<string, any> | null;
}

/**
 * Update entity response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UpdateEntityResponse {
  success: boolean;
  id: string;
  data: Record<string, any>;
}

/**
 * Delete entity response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface DeleteEntityResponse {
  success: boolean;
  id: string;
}

/**
 * List entities response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface ListEntitiesResponse {
  success: boolean;
  data: Record<string, any>[];
  total: number;
  hasMore: boolean;
}

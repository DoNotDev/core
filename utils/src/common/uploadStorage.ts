// packages/core/utils/src/common/uploadStorage.ts

/**
 * @fileoverview Upload storage rules of entity fields
 * @description What the storage backend must accept for an upload field: bucket, largest
 * stored file, stored file types. One derivation, read by the browser (crud image
 * processing defaults, upload size defaults) and by the tooling (`dn generate sql` writes
 * the Supabase bucket limits and storage.objects policies from it).
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */

/**
 * Supabase bucket of public uploads when the field names none (`fieldSpecific.bucket`).
 * Read by `SupabaseStorageAdapter` (where it uploads) and by `dn generate sql` (which
 * bucket gets the generated rules): one name, two readers.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const DEFAULT_UPLOAD_BUCKET = 'uploads';

/**
 * Supabase bucket of private files (`fieldSpecific.private: true`) when the field names
 * none (`fieldSpecific.bucket`). Read by `SupabaseStorageAdapter` (upload, signed URL,
 * delete) and by `dn generate sql` (a bucket with `public = false` and its policies).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const DEFAULT_PRIVATE_UPLOAD_BUCKET = 'private';

/**
 * Image processing defaults of image fields (crud `processImage`): full image fit in
 * `maxWidth` x `maxHeight`, thumbnail in `thumbWidth` x `thumbHeight`, both WebP.
 * A field overrides them with `options.fieldSpecific.image`.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const IMAGE_PROCESSING_DEFAULTS = Object.freeze({
  maxWidth: 1920,
  maxHeight: 1440,
  thumbWidth: 300,
  thumbHeight: 225,
  /** WebP quality of the full image (0-1) */
  quality: 0.85,
  /** WebP quality of the thumbnail (0-1) */
  thumbQuality: 0.65,
  /** Fill colour of transparent areas */
  background: '#FFFFFF',
});

/**
 * Upper bound of a stored WebP image, bytes per pixel of its box (`maxWidth` x
 * `maxHeight`), for any quality. Measured with the framework encoder (`@jsquash/webp`
 * 1.5, the one crud uses) on uniform random noise, the worst case for a lossy encoder:
 * 0.752 B/px at 1920x1440 q0.85 (2,079,028 bytes), 0.766 with alpha (2,118,400), 1.13
 * at q1.0 with alpha (3,123,102). Real photos stay far below (0.1-0.3 B/px). 1.2 covers
 * every quality with margin, so a field that raises `quality` keeps a working cap.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const WEBP_MAX_BYTES_PER_PIXEL = 1.2;

/**
 * Default largest file (bytes) of the upload fields stored as picked: `file` / `files`
 * 50 MiB, `document` / `documents` 25 MiB. A field overrides it with
 * `options.fieldSpecific.maxSize` (the picker check and the storage rule both read it).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const UPLOAD_MAX_SIZE_DEFAULTS = Object.freeze({
  file: 50 * 1024 * 1024,
  document: 25 * 1024 * 1024,
});

/**
 * Storage rule of one upload field: the bucket its files go to, whether that bucket is
 * private, the largest stored file and the stored file types (`null`: any type).
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export interface UploadStorageRule {
  /**
   * Bucket of the field's files: `fieldSpecific.bucket`, else {@link DEFAULT_UPLOAD_BUCKET}
   * (public) or {@link DEFAULT_PRIVATE_UPLOAD_BUCKET} (private)
   */
  bucket: string;
  /**
   * Private files (`fieldSpecific.private: true`): a bucket with `public = false`, read
   * through short-lived signed URLs. Public: a public bucket, read by permanent URL.
   */
  private: boolean;
  /** Largest stored file, bytes */
  maxBytes: number;
  /** Stored MIME types (`type/*` families allowed), `null` when any type may be stored */
  mimeTypes: readonly string[] | null;
}

/** Upload field types whose files are stored as picked (no processing); they may be private. */
const AS_PICKED_TYPES = Object.freeze({
  file: 'file',
  files: 'file',
  document: 'document',
  documents: 'document',
} as const);

/** Image field types (processed to WebP before upload). */
const IMAGE_TYPES: readonly string[] = ['image', 'images'];

/** Bucket names the generated SQL and the storage API both take as they are. */
const BUCKET_NAME = /^[a-z0-9][a-z0-9_.-]{0,62}$/;

/**
 * Tokens of an HTML `accept` value (`'image/*,application/pdf'`, `['.pdf', 'text/csv']`):
 * split on commas, trimmed, lowercased, empty ones dropped.
 *
 * @param accept - One accept string, or a list of them (each may hold several tokens)
 * @returns The tokens; empty = every file type is accepted
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export function acceptTokens(accept?: string | readonly string[]): string[] {
  const values = accept === undefined ? [] : [accept].flat();
  return values
    .flatMap((value) => value.split(','))
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

function fail(where: string, message: string): never {
  throw new Error(`${where}: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Positive integer option, or undefined when absent. */
function positiveInteger(where: string, key: string, value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    fail(where, `fieldSpecific.${key} must be a positive integer (got ${JSON.stringify(value)})`);
  }
  return value;
}

/**
 * Storage rule of an entity field ({@link UploadStorageRule}).
 *
 * - `image` / `images`: stored as WebP (full + thumbnail, `image/webp` only); largest file
 *   `fieldSpecific.storedMaxSize`, else {@link WEBP_MAX_BYTES_PER_PIXEL} x the full image box
 *   (`fieldSpecific.image.maxWidth` x `maxHeight`, else {@link IMAGE_PROCESSING_DEFAULTS}):
 *   3,317,760 bytes for 1920x1440.
 * - `file` / `files` / `document` / `documents`: stored as picked; largest file
 *   `fieldSpecific.maxSize`, else {@link UPLOAD_MAX_SIZE_DEFAULTS}. Types: the MIME tokens of
 *   `fieldSpecific.accept`; any type when it has none, when it names extensions (`.pdf`: the
 *   browser sends whatever type the OS reports for the extension) and for document fields
 *   without `accept` (their default accept names extensions).
 * - Private files (`fieldSpecific.private: true`, file and document fields only): same size
 *   and types, `private: true`, bucket default {@link DEFAULT_PRIVATE_UPLOAD_BUCKET}.
 * - Other field types: `null`.
 *
 * @param field - Entity field (`type`, `options.fieldSpecific`)
 * @param where - Field label for errors (`Entity.field`)
 * @returns The rule, or null for a field without uploads
 * @throws Error on an invalid `bucket`, `private`, `maxSize`, `storedMaxSize` or image box
 *
 * @example
 * uploadStorageOf({ type: 'images', options: { fieldSpecific: {} } }, 'Apartment.pictures');
 * // { bucket: 'uploads', private: false, maxBytes: 3317760, mimeTypes: ['image/webp'] }
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export function uploadStorageOf(
  field: { type: string; options?: { fieldSpecific?: unknown } },
  where: string
): UploadStorageRule | null {
  const asPicked = AS_PICKED_TYPES[field.type as keyof typeof AS_PICKED_TYPES];
  const isImage = IMAGE_TYPES.includes(field.type);
  if (!asPicked && !isImage) return null;
  const raw = field.options?.fieldSpecific;
  if (raw !== undefined && !isRecord(raw)) fail(where, 'options.fieldSpecific must be an object');
  const spec: Record<string, unknown> = raw ?? {};

  const bucketValue = spec.bucket;
  if (spec.private !== undefined && typeof spec.private !== 'boolean') {
    fail(where, `fieldSpecific.private must be a boolean (got ${JSON.stringify(spec.private)})`);
  }
  const isPrivate = spec.private === true;
  if (isPrivate && isImage) {
    fail(where, 'fieldSpecific.private is for file and document fields (images are always public)');
  }
  if (bucketValue !== undefined && (typeof bucketValue !== 'string' || !BUCKET_NAME.test(bucketValue))) {
    fail(where, `fieldSpecific.bucket must be a bucket name (lowercase letters, digits, '_', '.', '-'; 63 characters at most), got ${JSON.stringify(bucketValue)}`);
  }
  const bucket =
    (bucketValue as string | undefined) ??
    (isPrivate ? DEFAULT_PRIVATE_UPLOAD_BUCKET : DEFAULT_UPLOAD_BUCKET);

  if (isImage) {
    const image = spec.image;
    if (image !== undefined && !isRecord(image)) fail(where, 'fieldSpecific.image must be an object');
    const width = positiveInteger(where, 'image.maxWidth', image?.maxWidth) ?? IMAGE_PROCESSING_DEFAULTS.maxWidth;
    const height = positiveInteger(where, 'image.maxHeight', image?.maxHeight) ?? IMAGE_PROCESSING_DEFAULTS.maxHeight;
    const maxBytes =
      positiveInteger(where, 'storedMaxSize', spec.storedMaxSize) ??
      Math.ceil(WEBP_MAX_BYTES_PER_PIXEL * width * height);
    return { bucket, private: false, maxBytes, mimeTypes: ['image/webp'] };
  }

  const maxBytes = positiveInteger(where, 'maxSize', spec.maxSize) ?? UPLOAD_MAX_SIZE_DEFAULTS[asPicked!];
  const accept = spec.accept;
  if (accept !== undefined && typeof accept !== 'string') fail(where, 'fieldSpecific.accept must be a string');
  const tokens = acceptTokens(accept as string | undefined);
  const anyType =
    tokens.length === 0 || tokens.some((token) => token.startsWith('.') || !token.includes('/'));
  return {
    bucket,
    private: isPrivate,
    maxBytes,
    mimeTypes: anyType ? null : [...new Set(tokens)],
  };
}

// packages/core/types/src/storage/adapter.ts

/**
 * @fileoverview Storage Adapter Interface
 * @description Provider-agnostic interface for file/image storage.
 * Any storage backend (Firebase Storage, S3, Cloudflare R2, Supabase Storage) must implement this contract.
 *
 * @version 0.1.0
 * @since 0.5.0
 * @author AMBROISE PARK Consulting
 */

// =============================================================================
// Storage Types
// =============================================================================

/** Progress callback for upload operations (0-100) */
export type UploadProgressCallback = (percent: number) => void;

/** Options for file upload */
export interface UploadOptions {
  /**
   * Folder path within the storage bucket (e.g. 'photos/2024'). Omit to upload to bucket root.
   * An entity file goes under its entity's folder, `<collection>/[<tenant>/][<owner>/][<sub-folder>]`
   * (crud's upload fields build it, `useUploadFolder`; `uploadFolder` of @donotdev/core): the
   * Supabase CRUD service and storage policies refuse any other.
   */
  storagePath?: string;
  /**
   * Bucket of the upload (the field's `fieldSpecific.bucket`). Omit for the adapter's
   * default (Supabase: `DEFAULT_UPLOAD_BUCKET` for `upload`, `DEFAULT_PRIVATE_UPLOAD_BUCKET`
   * for `uploadPrivate`). Adapters with a single store (Firebase) reject it.
   */
  bucket?: string;
  /** Custom filename override */
  filename?: string;
  /** Progress callback */
  onProgress?: UploadProgressCallback;
  /** AbortSignal to cancel the upload */
  signal?: AbortSignal;
}

/** Result of an upload operation */
export interface UploadResult {
  /** Public URL of the uploaded file */
  url: string;
  /** Storage path of the uploaded file (for deletion) */
  path: string;
}

/**
 * Result of a private upload ({@link IStorageAdapter.uploadPrivate}): the storage path
 * within the bucket only (the bucket is the field's, never stored with the file). A private file has no permanent URL; it is read through a short-lived signed
 * URL ({@link IStorageAdapter.getSignedUrl}).
 *
 * @version 0.1.0
 * @since 0.3.10
 */
export interface PrivateUploadResult {
  /** Storage path of the uploaded file within its private bucket (no bucket prefix) */
  path: string;
}

// =============================================================================
// IStorageAdapter Interface
// =============================================================================

/**
 * Provider-agnostic storage adapter interface.
 *
 * Two stores: public files (`upload` / `delete` / `getUrl`: permanent URL, readable by
 * anyone who has it) and private files (`uploadPrivate` / `deletePrivate` /
 * `getSignedUrl`: no permanent URL, read through a short-lived signed URL that the
 * backend issues only to authorized users). File fields with
 * `options.fieldSpecific.private: true` use private buckets. An adapter that cannot
 * keep private files rejects the three private methods with an error (never stores
 * them publicly).
 *
 * Implementations:
 * - `SupabaseStorageAdapter` (Supabase Storage; private files in private buckets named by
 *   the field, `fieldSpecific.bucket`, default `DEFAULT_PRIVATE_UPLOAD_BUCKET`)
 * - `FirebaseStorageAdapter` (Firebase Storage; private files rejected)
 * - `DemoStorageAdapter` (in-browser Data URLs)
 *
 * @version 0.2.0
 * @since 0.5.0
 */
export interface IStorageAdapter {
  /** Upload a file or blob to storage. Returns the public URL and storage path. */
  upload(file: File | Blob, options?: UploadOptions): Promise<UploadResult>;

  /**
   * Delete a file by its URL or storage path. A URL names its bucket; a path is in
   * `options.bucket` (default: the adapter's default bucket).
   */
  delete(
    urlOrPath: string,
    options?: { signal?: AbortSignal; bucket?: string }
  ): Promise<void>;

  /** Get the public download URL for a storage path (in `options.bucket`, default: the adapter's). */
  getUrl(path: string, options?: { bucket?: string }): Promise<string>;

  /**
   * Upload a file or blob to a private bucket (`options.bucket`, default: the adapter's
   * private bucket). Returns its storage path only (no URL). Throws when the adapter
   * cannot keep private files.
   */
  uploadPrivate(
    file: File | Blob,
    options?: UploadOptions
  ): Promise<PrivateUploadResult>;

  /** Delete a private file by its storage path, in `options.bucket` (default: the adapter's private bucket). */
  deletePrivate(
    path: string,
    options?: { signal?: AbortSignal; bucket?: string }
  ): Promise<void>;

  /**
   * Get a short-lived signed download URL for a private storage path. The backend
   * authorizes the caller (e.g. Supabase Storage RLS SELECT policy) before signing.
   *
   * @param path - Storage path returned by `uploadPrivate`
   * @param expiresInSeconds - Lifetime of the URL in seconds
   * @param options - `bucket`: the file's private bucket (default: the adapter's private bucket)
   */
  getSignedUrl(
    path: string,
    expiresInSeconds: number,
    options?: { bucket?: string }
  ): Promise<string>;
}

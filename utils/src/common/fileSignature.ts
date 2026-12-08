// packages/core/utils/src/common/fileSignature.ts

/**
 * @fileoverview File signatures (magic bytes)
 * @description Detects a file's real type from its first bytes, never from its name or
 * declared Content-Type. One table: crud checks its WebP encoder's output with it before
 * uploading; add a row to recognise another type.
 *
 * @version 0.1.0
 * @since 0.3.16
 * @author AMBROISE PARK Consulting
 */

/** One byte pattern of a signature: `bytes` expected starting at `offset` */
interface SignaturePart {
  offset: number;
  bytes: readonly number[];
}

/** ASCII codes of `text` */
function ascii(text: string): number[] {
  return Array.from(text, (char) => char.charCodeAt(0));
}

/**
 * Magic bytes per MIME type: a file is of that type when every part matches.
 * Add a type by adding a row.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export const FILE_SIGNATURES = {
  /** RIFF container (bytes 0-3) holding WebP (bytes 8-11); bytes 4-7 are the size */
  'image/webp': [
    { offset: 0, bytes: ascii('RIFF') },
    { offset: 8, bytes: ascii('WEBP') },
  ],
  'image/jpeg': [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  'image/png': [
    { offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  ],
} as const satisfies Record<string, readonly SignaturePart[]>;

/**
 * A MIME type the signature table knows.
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export type FileSignatureType = keyof typeof FILE_SIGNATURES;

/** Bytes any signature needs: enough to read from the start of a file */
export const FILE_SIGNATURE_LENGTH = 16;

/**
 * True when `bytes` (the start of a file, at least {@link FILE_SIGNATURE_LENGTH}
 * bytes when the file has them) carry the signature of `type`.
 *
 * @example
 * ```ts
 * matchesFileSignature(new Uint8Array(await blob.slice(0, 16).arrayBuffer()), 'image/webp');
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export function matchesFileSignature(
  bytes: Uint8Array,
  type: FileSignatureType
): boolean {
  return FILE_SIGNATURES[type].every((part) =>
    part.bytes.every((byte, i) => bytes[part.offset + i] === byte)
  );
}

/**
 * The MIME type whose signature `bytes` carry, or null when none matches.
 *
 * @example
 * ```ts
 * detectFileSignature(firstBytes); // 'image/png' for a PNG named photo.webp
 * ```
 *
 * @version 0.1.0
 * @since 0.3.16
 */
export function detectFileSignature(
  bytes: Uint8Array
): FileSignatureType | null {
  for (const type of Object.keys(FILE_SIGNATURES) as FileSignatureType[]) {
    if (matchesFileSignature(bytes, type)) return type;
  }
  return null;
}

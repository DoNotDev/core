// packages/core/utils/src/common/__tests__/fileSignature.test.ts

import { describe, it, expect } from 'vitest';

import {
  detectFileSignature,
  matchesFileSignature,
} from '../fileSignature';

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

/** RIFF, 4 size bytes, WEBP, then the VP8 chunk header */
const WEBP = new Uint8Array([
  ...ascii('RIFF'),
  0x24,
  0,
  0,
  0,
  ...ascii('WEBP'),
  ...ascii('VP8 '),
]);
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d,
]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
/** RIFF container that is not WebP (a WAV file) */
const WAV = new Uint8Array([
  ...ascii('RIFF'),
  0x24,
  0,
  0,
  0,
  ...ascii('WAVE'),
  ...ascii('fmt '),
]);

describe('matchesFileSignature', () => {
  it('accepts WebP bytes as image/webp', () => {
    expect(matchesFileSignature(WEBP, 'image/webp')).toBe(true);
  });

  it('refuses PNG bytes as image/webp (Safari canvas output under a .webp name)', () => {
    expect(matchesFileSignature(PNG, 'image/webp')).toBe(false);
  });

  it('refuses a RIFF container that is not WebP', () => {
    expect(matchesFileSignature(WAV, 'image/webp')).toBe(false);
  });

  it('refuses bytes shorter than the signature', () => {
    expect(matchesFileSignature(WEBP.slice(0, 10), 'image/webp')).toBe(false);
    expect(matchesFileSignature(new Uint8Array(), 'image/png')).toBe(false);
  });
});

describe('detectFileSignature', () => {
  it.each([
    [WEBP, 'image/webp'],
    [PNG, 'image/png'],
    [JPEG, 'image/jpeg'],
  ] as const)('detects %#', (bytes, type) => {
    expect(detectFileSignature(bytes)).toBe(type);
  });

  it('returns null for unknown bytes', () => {
    expect(detectFileSignature(WAV)).toBeNull();
    expect(detectFileSignature(new TextEncoder().encode('hello'))).toBeNull();
  });
});

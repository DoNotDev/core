// packages/core/utils/src/common/__tests__/uploadStorage.test.ts

import { describe, it, expect } from 'vitest';

import {
  acceptTokens,
  DEFAULT_PRIVATE_UPLOAD_BUCKET,
  DEFAULT_UPLOAD_BUCKET,
  uploadStorageOf,
  UPLOAD_MAX_SIZE_DEFAULTS,
} from '../uploadStorage';

const rule = (type: string, fieldSpecific?: unknown) =>
  uploadStorageOf({ type, options: fieldSpecific === undefined ? {} : { fieldSpecific } }, 'E.f');

describe('uploadStorageOf', () => {
  it('image fields: WebP only, the default bucket, 1.2 B/px of the 1920x1440 box', () => {
    expect(rule('images', {})).toEqual({
      bucket: DEFAULT_UPLOAD_BUCKET,
      private: false,
      maxBytes: 3_317_760,
      mimeTypes: ['image/webp'],
    });
    expect(rule('image')).toEqual(rule('images'));
  });

  it('image fields: the cap follows the field box, storedMaxSize overrides it', () => {
    expect(rule('image', { image: { maxWidth: 4000, maxHeight: 3000 } })?.maxBytes).toBe(14_400_000);
    expect(rule('image', { image: { maxWidth: 800 } })?.maxBytes).toBe(Math.ceil(1.2 * 800 * 1440));
    expect(rule('image', { storedMaxSize: 1_000_000 })?.maxBytes).toBe(1_000_000);
  });

  it('names the field bucket', () => {
    expect(rule('images', { bucket: 'apartments' })?.bucket).toBe('apartments');
  });

  it('file and document fields: maxSize, else the defaults; MIME accept only', () => {
    expect(rule('files')).toEqual({ bucket: 'uploads', private: false, maxBytes: UPLOAD_MAX_SIZE_DEFAULTS.file, mimeTypes: null });
    expect(rule('document')).toEqual({ bucket: 'uploads', private: false, maxBytes: UPLOAD_MAX_SIZE_DEFAULTS.document, mimeTypes: null });
    expect(rule('documents', { accept: 'application/pdf, image/*', maxSize: 5_000_000 })).toEqual({
      bucket: 'uploads',
      private: false,
      maxBytes: 5_000_000,
      mimeTypes: ['application/pdf', 'image/*'],
    });
  });

  it('an extension in accept takes any type (the browser type of an extension varies)', () => {
    expect(rule('file', { accept: 'application/pdf,.csv' })?.mimeTypes).toBeNull();
  });

  it('private files: a private bucket, named on the field like a public one', () => {
    expect(rule('file', { private: true })).toEqual({
      bucket: DEFAULT_PRIVATE_UPLOAD_BUCKET,
      private: true,
      maxBytes: UPLOAD_MAX_SIZE_DEFAULTS.file,
      mimeTypes: null,
    });
    expect(rule('documents', { private: true, bucket: 'apartment-documents' })?.bucket).toBe('apartment-documents');
  });

  it('other types have no rule', () => {
    expect(rule('text')).toBeNull();
  });

  it('fails loud on invalid options', () => {
    expect(() => rule('images', { bucket: 'Bad Name' })).toThrow(/E\.f: fieldSpecific\.bucket/);
    expect(() => rule('image', { private: true })).toThrow(/images are always public/);
    expect(() => rule('file', { private: 'yes' })).toThrow(/fieldSpecific\.private must be a boolean/);
    expect(() => rule('image', { image: { maxWidth: 0 } })).toThrow(/image\.maxWidth/);
    expect(() => rule('image', { storedMaxSize: 1.5 })).toThrow(/storedMaxSize/);
    expect(() => rule('file', { maxSize: -1 })).toThrow(/maxSize/);
  });
});

describe('acceptTokens', () => {
  it('splits, trims and lowercases', () => {
    expect(acceptTokens([' image/*, application/PDF ', '.CSV'])).toEqual(['image/*', 'application/pdf', '.csv']);
    expect(acceptTokens()).toEqual([]);
  });
});

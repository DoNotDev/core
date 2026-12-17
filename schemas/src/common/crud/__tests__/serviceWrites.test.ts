// packages/core/schemas/src/common/crud/__tests__/serviceWrites.test.ts

/**
 * @fileoverview The client side of the CRUD service's writes
 * @description Callable names and request shapes, the stored row checked, the service's
 * refusal kept, a view entity refused before any call.
 */

import { describe, expect, it, vi } from 'vitest';

import { DoNotDevError } from '@donotdev/types';

import { defineEntity } from '../../defineEntity';
import { serviceWrites } from '../serviceWrites';

function callable(reply: unknown) {
  const call = vi.fn(async () => reply);
  return { call, writes: serviceWrites({ call } as never, 'TestAdapter') };
}

describe('serviceWrites', () => {
  it('create_ / update_ / delete_<collection> with their request shapes', async () => {
    const { call, writes } = callable({ id: 'r1', name: 'x' });
    await expect(writes.create('notes', { name: 'x' })).resolves.toEqual({ id: 'r1', name: 'x' });
    await writes.update('notes', 'r1', { name: 'y' });
    await writes.delete('notes', 'r1');
    expect(call.mock.calls[0]).toEqual(['create_notes', { payload: { name: 'x' }, idempotencyKey: expect.any(String) }]);
    expect(call.mock.calls[1]).toEqual(['update_notes', { id: 'r1', payload: { name: 'y' }, idempotencyKey: expect.any(String) }]);
    expect(call.mock.calls[2]).toEqual(['delete_notes', { id: 'r1' }]);
  });

  it('a create or update reply without a row fails loud', async () => {
    const { writes } = callable(null);
    await expect(writes.create('notes', {})).rejects.toBeInstanceOf(DoNotDevError);
  });

  it("keeps the service's refusal", async () => {
    const refusal = new DoNotDevError('Not allowed', 'permission-denied');
    const call = vi.fn(async () => {
      throw refusal;
    });
    await expect(serviceWrites({ call } as never, 'TestAdapter').delete('notes', 'r1')).rejects.toBe(refusal);
  });

  it('refuses every write to a view entity before any call', async () => {
    defineEntity({
      name: 'NotePreview',
      collection: 'note_previews',
      view: 'select n.id, n.status, n.title from notes n',
      access: { read: 'guest' },
      fields: { title: { name: 'title', label: 'Title', type: 'text', visibility: 'guest' } },
    });
    const { call, writes } = callable({ id: 'r1' });
    const refused = expect.objectContaining({ code: 'permission-denied', details: expect.objectContaining({ reason: 'view' }) });
    await expect(writes.create('note_previews', {})).rejects.toEqual(refused);
    await expect(writes.bulk('note_previews', { deletes: ['r1'] })).rejects.toEqual(refused);
    expect(call).not.toHaveBeenCalled();
  });
});

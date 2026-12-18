import { describe, it, expect, vi } from 'vitest';

import { EDITABLE } from '@donotdev/types';

import { assertCanWrite, assertNotView } from '../crud/access';
import { defineEntity } from '../defineEntity';
import { describeEntity } from '../fieldSemantics';
import { DEFAULT_STATUS_OPTIONS, baseFields } from '../visibility';

/** Minimal valid entity for tests */
function minimalEntity(overrides: Record<string, any> = {}) {
  const baseFields = {
    title: {
      name: 'title',
      label: 'Title',
      type: 'text' as const,
      visibility: 'user' as const,
      validation: { required: true },
    },
  };

  // Ensure all fields have name and label
  const processFields = (fields: Record<string, any>): Record<string, any> => {
    const processed: Record<string, any> = {};
    for (const [key, field] of Object.entries(fields)) {
      processed[key] = {
        name: key,
        label: field.label || key.charAt(0).toUpperCase() + key.slice(1),
        ...field,
      };
    }
    return processed;
  };

  const mergedFields = overrides.fields
    ? { ...baseFields, ...processFields(overrides.fields) }
    : baseFields;

  return {
    name: 'Product',
    collection: 'products',
    ...overrides,
    fields: mergedFields,
  };
}

describe('defineEntity', () => {
  describe('basic behavior', () => {
    it('returns entity with merged technical fields', () => {
      const result = defineEntity(minimalEntity());

      // User field present
      expect(result.fields.title).toBeDefined();
      expect(result.fields.title!.type).toBe('text');

      // Technical fields auto-added
      expect(result.fields.id).toBeDefined();
      expect(result.fields.createdAt).toBeDefined();
      expect(result.fields.updatedAt).toBeDefined();
      expect(result.fields.createdById).toBeDefined();
      expect(result.fields.updatedById).toBeDefined();
      expect(result.fields.status).toBeDefined();
    });

    it('sets default access config', () => {
      const result = defineEntity(minimalEntity());

      expect(result.access).toEqual({
        create: 'admin',
        read: 'guest',
        update: 'admin',
        delete: 'admin',
      });
    });

    it('merges custom access with defaults', () => {
      const result = defineEntity(
        minimalEntity({ access: { create: 'guest' } })
      );

      expect(result.access.create).toBe('guest');
      expect(result.access.read).toBe('guest'); // default preserved
      expect(result.access.delete).toBe('admin'); // default preserved
    });

    it('sets default namespace from entity name', () => {
      const result = defineEntity(minimalEntity());

      expect(result.namespace).toBe('entity-product');
    });

    it('preserves custom namespace', () => {
      const result = defineEntity(minimalEntity({ namespace: 'custom-ns' }));

      expect(result.namespace).toBe('custom-ns');
    });
  });

  describe('form config', () => {
    it('sets default form config when not provided', () => {
      const result = defineEntity(minimalEntity());

      expect(result.form).toBeDefined();
      expect(result.form!.type).toBe('single');
      expect(result.form!.layout?.columns).toBe(1);
      expect(result.form!.behavior?.showProgress).toBe(false);
    });

    it('merges user form config with defaults', () => {
      const result = defineEntity(
        minimalEntity({
          form: { type: 'single', layout: { columns: 2 } },
        })
      );

      expect(result.form!.layout?.columns).toBe(2);
      // Defaults still applied
      expect(result.form!.behavior?.showProgress).toBe(false);
    });
  });

  describe('status field', () => {
    it('has default status options (draft, available, deleted)', () => {
      const result = defineEntity(minimalEntity());
      const statusField = result.fields.status;

      expect(statusField.validation?.options).toBeDefined();
      const values = (
        statusField.validation!.options as Array<{ value: string }>
      ).map((o) => o.value);
      expect(values).toContain('draft');
      expect(values).toContain('available');
      expect(values).toContain('deleted');
    });

    it('merges user status options with defaults (no duplicates)', () => {
      const result = defineEntity(
        minimalEntity({
          fields: {
            title: {
              type: 'text',
              visibility: 'user',
              validation: { required: true },
            },
            status: {
              validation: {
                options: [
                  { value: 'sold', label: 'Sold' },
                  { value: 'draft', label: 'Custom Draft' }, // duplicate — should not appear twice
                ],
              },
            },
          },
        })
      );

      const statusField = result.fields.status;
      const options = statusField.validation!.options as Array<{
        value: string;
        label: string;
      }>;
      const values = options.map((o) => o.value);

      // Default options present
      expect(values).toContain('draft');
      expect(values).toContain('available');
      expect(values).toContain('deleted');
      // Custom option added
      expect(values).toContain('sold');
      // No duplicate draft
      expect(values.filter((v) => v === 'draft').length).toBe(1);
    });

    it('lets the entity override status field defaults (type, visibility)', () => {
      const result = defineEntity(
        minimalEntity({
          fields: {
            title: {
              type: 'text',
              visibility: 'user',
              validation: { required: true },
            },
            status: {
              visibility: 'user',
              type: 'text',
            },
          },
        })
      );

      const statusField = result.fields.status;
      expect(statusField.type).toBe('text');
      expect(statusField.visibility).toBe('user');
    });
  });

  describe('scope field', () => {
    it('auto-adds scope field when scope is configured', () => {
      const result = defineEntity(
        minimalEntity({
          scope: { field: 'companyId', provider: 'company' },
        })
      );

      expect(result.fields.companyId).toBeDefined();
      expect(result.fields.companyId!.type).toBe('reference');
      expect(result.fields.companyId!.visibility).toBe('technical');
      expect(result.fields.companyId!.editable).toBe(EDITABLE.CREATE_ONLY);
    });

    it('derives collection from field name (companyId -> companies)', () => {
      const result = defineEntity(
        minimalEntity({
          scope: { field: 'companyId', provider: 'company' },
        })
      );

      expect(result.fields.companyId!.validation?.reference).toBe('companies');
    });

    it('derives collection with simple pluralization (orgId -> orgs)', () => {
      const result = defineEntity(
        minimalEntity({
          scope: { field: 'orgId', provider: 'org' },
        })
      );

      expect(result.fields.orgId!.validation?.reference).toBe('orgs');
    });

    it('uses explicit collection when provided', () => {
      const result = defineEntity(
        minimalEntity({
          scope: {
            field: 'orgId',
            provider: 'org',
            collection: 'organizations',
          },
        })
      );

      expect(result.fields.orgId!.validation?.reference).toBe('organizations');
    });

    it('keeps a scope field the entity declares, always required and create-only', () => {
      const bot = { name: 'bot', label: 'bot', type: 'text', visibility: 'user', editable: true, validation: { maxLength: 120 } };
      const result = defineEntity(minimalEntity({ fields: { bot }, scope: { field: 'bot', provider: 'tenant' } }));

      expect(result.fields.bot).toEqual({
        ...bot,
        editable: EDITABLE.CREATE_ONLY,
        validation: { maxLength: 120, required: true },
      });
    });
  });

  describe('validation — listFields', () => {
    it('passes when all listFields reference valid fields', () => {
      expect(() =>
        defineEntity(minimalEntity({ listFields: ['title'] }))
      ).not.toThrow();
    });

    it('throws when listFields reference non-existent field', () => {
      expect(() =>
        defineEntity(minimalEntity({ listFields: ['nonexistent'] }))
      ).toThrow('do not exist');
    });
  });

  describe('sql', () => {
    it('passes entity.sql through unchanged', () => {
      const sql = 'CREATE OR REPLACE VIEW v AS SELECT 1;';
      expect(defineEntity(minimalEntity({ sql })).sql).toBe(sql);
    });

    it('leaves sql undefined when absent', () => {
      expect(defineEntity(minimalEntity()).sql).toBeUndefined();
    });

    it('throws when sql is not a string', () => {
      expect(() => defineEntity(minimalEntity({ sql: 42 }))).toThrow();
    });
  });

  describe('validation — audiences', () => {
    const owned = { ownership: { ownerFields: ['createdById'] } };

    it('keeps rule-form audiences as given and normalizes them in the descriptor', () => {
      const entity = defineEntity(minimalEntity({ access: { read: { tier: 'pro' }, update: [{ role: 'user', owner: true }] }, ...owned }));
      expect(entity.access).toEqual({ create: 'admin', read: { tier: 'pro' }, update: [{ role: 'user', owner: true }], delete: 'admin' });
      const { audience } = describeEntity(entity).access;
      expect(audience.read).toEqual([{ tier: 'pro' }, { role: 'admin' }, { owner: true }]);
      expect(audience.update).toEqual([{ role: 'user', owner: true }, { role: 'admin' }]);
    });

    it('accepts rule-form field visibility and editable', () => {
      const fields = {
        proNote: { type: 'text', visibility: { tier: 'pro' }, editable: [{ role: 'user', tier: 'ai' }] },
        ownNote: { type: 'text', visibility: 'owner', editable: { owner: true } },
      };
      const { fields: described } = describeEntity(defineEntity(minimalEntity({ fields, ...owned })));
      expect(described.proNote!.visibleTo).toEqual([{ tier: 'pro' }, { role: 'admin' }]);
      expect(described.proNote!.editRule.edit).toEqual({ audience: [{ role: 'user', tier: 'ai' }, { role: 'admin' }] });
      expect(described.ownNote!.editRule.create).toEqual({ audience: [{ owner: true }, { role: 'admin' }] });
    });

    it('throws on a malformed rule: unknown key, empty rule, empty list, bad values', () => {
      expect(() => defineEntity(minimalEntity({ access: { read: { plan: 'pro' } } }))).toThrow('access.read has unknown keys: plan');
      expect(() => defineEntity(minimalEntity({ access: { read: {} } }))).toThrow("access.read is empty: it would admit anyone; write 'guest'");
      expect(() => defineEntity(minimalEntity({ access: { read: [] } }))).toThrow("access.read is an empty list: it admits no caller; write 'server'");
      expect(() => defineEntity(minimalEntity({ access: { read: [{ owner: 'yes' }] }, ...owned }))).toThrow('access.read[0].owner must be true');
      expect(() => defineEntity(minimalEntity({ access: { read: { tenantRole: '' } } }))).toThrow('tenantRole must be true (any role) or a role name');
      expect(() => defineEntity(minimalEntity({ access: { read: { role: 7 } } }))).toThrow('access.read.role must be a role name');
    });

    it('throws on a tier without a level (it would admit no caller)', () => {
      expect(() => defineEntity(minimalEntity({ access: { read: { tier: 'gold' } } }))).toThrow('access.read.tier is "gold": use a tier with a level');
      expect(() =>
        defineEntity(minimalEntity({ fields: { note: { type: 'text', visibility: { tier: 'gold' } } } }))
      ).toThrow("field 'note' visibility.tier is \"gold\"");
    });

    it('an owner rule needs owner fields; a tenant rule needs a scope', () => {
      expect(() => defineEntity(minimalEntity({ access: { read: { owner: true } } }))).toThrow(
        'access.read has an owner rule but the entity declares no ownership.ownerFields'
      );
      expect(() => defineEntity(minimalEntity({ fields: { note: { type: 'text', visibility: 'owner' } } }))).toThrow(
        "field 'note' visibility has an owner rule"
      );
      expect(() => defineEntity(minimalEntity({ access: { update: { tenantRole: 'editor' } } }))).toThrow(
        'access.update has a tenantRole rule but the entity declares no scope'
      );
      const scoped = defineEntity(
        minimalEntity({ access: { update: { tenantRole: 'editor' } }, scope: { field: 'siteId', provider: 'site' } })
      );
      expect(describeEntity(scoped).access.scope).toBe('siteId');
      expect(describeEntity(scoped).access.audience.update).toEqual([{ tenantRole: 'editor' }, { role: 'admin' }]);
    });

    it("'server' admits no caller: an empty audience", () => {
      const entity = defineEntity(minimalEntity({ access: { create: 'server', read: 'server', update: 'server', delete: 'server' } }));
      expect(describeEntity(entity).access.audience).toEqual({ create: [], read: [], update: [], delete: [] });
    });
  });

  describe('validation — vector fields', () => {
    it('needs options.fieldSpecific.dimensions, a positive integer', () => {
      const vector = (fieldSpecific: unknown) =>
        minimalEntity({ fields: { embedding: { type: 'vector', visibility: 'admin', options: { fieldSpecific } } } });
      expect(describeEntity(defineEntity(vector({ dimensions: 4 }))).fields.embedding!.value.kind).toBe('vector');
      expect(() => defineEntity(vector(undefined))).toThrow("field 'embedding' (vector) needs options.fieldSpecific.dimensions");
      expect(() => defineEntity(vector({ dimensions: 0 }))).toThrow('a positive integer');
      expect(() => defineEntity(vector({ dimensions: 1.5 }))).toThrow('a positive integer');
    });

    it('is written by app code, never a form input', () => {
      const entity = defineEntity(
        minimalEntity({ fields: { embedding: { type: 'vector', visibility: 'admin', options: { fieldSpecific: { dimensions: 2 } } } } })
      );
      const field = describeEntity(entity).fields.embedding!;
      expect(field.write).toBe('program');
      expect(field.editableFor({ uid: 'a', role: 'super', tier: 'free', memberships: [] }, 'edit')).toBe(false);
    });
  });

  describe('validation — access keys', () => {
    it('throws on an unknown access key instead of ignoring it', () => {
      expect(() => defineEntity(minimalEntity({ access: { read: 'guest', reed: 'admin' } }))).toThrow(
        'access has unknown keys: reed (allowed: create, read, update, delete, readWhen)'
      );
    });

    it('refuses rowAuth, naming the tier audience that replaces it (rows would be public otherwise)', () => {
      expect(() =>
        defineEntity(minimalEntity({ access: { read: 'guest', rowAuth: { required: 'ruleRequired' } } }))
      ).toThrow("access has unknown keys: rowAuth (removed in @donotdev/core 0.5: say who reads the rows with the read audience, e.g. access: { read: { tier: 'pro' } }");
    });

    it('throws when access is not an object', () => {
      expect(() => defineEntity(minimalEntity({ access: 'admin' }))).toThrow('access must be an object');
    });
  });

  describe('validation — access.readWhen', () => {
    const conditionFields = {
      endsOn: { type: 'date', visibility: 'guest' },
      publishedAt: { type: 'timestamp', visibility: 'guest' },
      rank: { type: 'number', visibility: 'guest' },
      label: { type: 'text', visibility: 'guest' },
      secret: { type: 'text', visibility: 'admin' },
      tags: { type: 'multiselect', visibility: 'guest', validation: { options: [{ value: 'a', label: 'a' }] } },
    };
    const withConditions = (readWhen: unknown, read = 'guest') =>
      minimalEntity({ fields: conditionFields, access: { read, readWhen } });

    it('keeps the conditions and describes them', () => {
      const readWhen = [
        { field: 'endsOn', operator: '>=', value: { now: 'date', timeZone: 'Europe/Paris' } },
        { field: 'publishedAt', operator: '<=', value: { now: 'instant' } },
        { field: 'rank', operator: '>', value: 2 },
        { field: 'label', operator: '==', value: 'on' },
        { field: 'status', operator: '==', value: 'available' },
      ];
      const result = defineEntity(withConditions(readWhen));
      expect(result.access.readWhen).toEqual(readWhen);
    });

    it('throws on a field that does not exist, an operator outside the five, a misfit value', () => {
      expect(() => defineEntity(withConditions([{ field: 'ghost', operator: '==', value: 'x' }]))).toThrow(
        'access.readWhen[0].field names "ghost", which is not a field of the entity'
      );
      expect(() => defineEntity(withConditions([{ field: 'label', operator: '!=', value: 'x' }]))).toThrow(
        'access.readWhen[0].operator is "!=": use one of ==, <, <=, >, >='
      );
      expect(() => defineEntity(withConditions([{ field: 'rank', operator: '==', value: '2' }]))).toThrow(
        'the value must be a number (the field holds number)'
      );
      expect(() => defineEntity(withConditions([{ field: 'endsOn', operator: '>=', value: { now: 'instant' } }]))).toThrow(
        "{ now: 'instant' } compares with a timestamp field, this one holds date"
      );
      expect(() =>
        defineEntity(withConditions([{ field: 'endsOn', operator: '>=', value: { now: 'date', timeZone: 'Mars/Olympus' } }]))
      ).toThrow('timeZone "Mars/Olympus" is not an IANA time zone');
      expect(() => defineEntity(withConditions([{ field: 'endsOn', operator: '>=', value: '2026-01-01' }]))).toThrow(
        'a date field compares with the time of the read'
      );
      expect(() => defineEntity(withConditions([{ field: 'tags', operator: '==', value: 'a' }]))).toThrow(
        'a json field cannot be a read condition'
      );
    });

    it('throws on a condition field the readers do not see, and on an admin-only entity', () => {
      expect(() => defineEntity(withConditions([{ field: 'secret', operator: '==', value: 'x' }]))).toThrow(
        'access.readWhen[0].field \'secret\' has visibility "admin", but every caller that reads the entity (access.read guest) filters on it'
      );
      expect(() => defineEntity(withConditions([{ field: 'label', operator: '==', value: 'x' }], 'admin'))).toThrow(
        'access.readWhen has no effect: only admins read the entity'
      );
    });

    it('throws on a malformed list or condition', () => {
      expect(() => defineEntity(withConditions({ field: 'label' }))).toThrow('access.readWhen must be a list');
      expect(() => defineEntity(withConditions([{ field: 'label', operator: '==', value: 'x', or: [] }]))).toThrow(
        'access.readWhen[0] has unknown keys: or'
      );
    });
  });

  describe('validation — mirror fields', () => {
    const withMirror = (mirror: unknown, extra: Record<string, unknown> = {}) =>
      minimalEntity({
        fields: {
          brandId: { type: 'reference', visibility: 'guest', validation: { reference: 'brands' } },
          brandStatus: { type: 'text', visibility: 'guest', mirror, ...extra },
        },
      });

    it('describes the mirror (reference field, its collection, the copied field) and never lets anyone write it', () => {
      const result = defineEntity(withMirror({ of: 'brandId', field: 'status' }));
      expect(result.fields.brandStatus.mirror).toEqual({ of: 'brandId', field: 'status' });
    });

    it('throws when of is not a reference field, on editable, on a malformed mirror', () => {
      expect(() => defineEntity(withMirror({ of: 'title', field: 'status' }))).toThrow(
        `field 'brandStatus' mirror.of names "title", which is not a reference field of the entity`
      );
      expect(() => defineEntity(withMirror({ of: 'brandId', field: 'status' }, { editable: 'admin' }))).toThrow(
        'the backend writes a mirror, so it takes no editable'
      );
      expect(() => defineEntity(withMirror({ of: 'brandId' }))).toThrow('mirror.field must be the name of a field');
      expect(() => defineEntity(withMirror({ of: 'brandId', field: 'status', via: 'x' }))).toThrow('mirror has unknown keys: via');
      expect(() => defineEntity(withMirror('brandId'))).toThrow('mirror must be an object { of, field }');
    });
  });

  describe('validation — ownership (rows a non-admin changes)', () => {
    it.each(['update', 'delete'] as const)('throws when access.%s is below admin without owner fields, naming the fix', (op) => {
      expect(() => defineEntity(minimalEntity({ access: { [op]: 'user' } }))).toThrow(
        `access.${op} is 'user' but nothing says which rows a non-admin may ${op}`
      );
      expect(() => defineEntity(minimalEntity({ access: { [op]: 'guest' } }))).toThrow(
        "Declare ownership: { ownerFields: ['createdById'] }"
      );
    });

    it('accepts update / delete below admin with owner fields, and admin thresholds without them', () => {
      const owned = defineEntity(
        minimalEntity({ access: { update: 'user', delete: 'guest' }, ownership: { ownerFields: ['createdById'] } })
      );
      expect(owned.access.update).toBe('user');
      expect(() => defineEntity(minimalEntity({ access: { update: 'super' } }))).not.toThrow();
    });

    it('throws on an owner field that does not exist', () => {
      expect(() => defineEntity(minimalEntity({ ownership: { ownerFields: ['ghost'] } }))).toThrow(
        "ownership.ownerFields names 'ghost', which is not a field"
      );
    });
  });

  // S29c: postal code + city on one line (`field.row`); forms group consecutive fields only.
  describe('validation — form rows', () => {
    const text = { type: 'text', visibility: 'user' };

    it('accepts consecutive fields of a row and passes the row through', () => {
      const entity = defineEntity(minimalEntity({
        fields: {
          postalCode: { ...text, row: { name: 'city', grow: 1 } },
          city: { ...text, row: { name: 'city', grow: 2 } },
        },
      }));
      expect(entity.fields.city.row).toEqual({ name: 'city', grow: 2 });
    });

    it('throws when the fields of a row are not declared one after the other', () => {
      expect(() => defineEntity(minimalEntity({
        fields: {
          postalCode: { ...text, row: { name: 'city' } },
          line1: text,
          city: { ...text, row: { name: 'city' } },
        },
      }))).toThrow("field 'city' is in form row 'city', but the fields of a row must be declared one after the other");
    });

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('throws on row.grow %s', (grow) => {
      expect(() => defineEntity(minimalEntity({
        fields: { city: { ...text, row: { name: 'city', grow } } },
      }))).toThrow("field 'city' row.grow must be a positive number");
    });
  });

  describe('validation — rateLimit', () => {
    it('passes a create limit through unchanged', () => {
      const rateLimit = { create: { max: 5, windowSeconds: 600 } };
      expect(defineEntity(minimalEntity({ rateLimit })).rateLimit).toEqual(rateLimit);
    });

    it('throws on a missing or malformed create limit', () => {
      expect(() => defineEntity(minimalEntity({ rateLimit: {} }))).toThrow('rateLimit.create must be an object');
      expect(() => defineEntity(minimalEntity({ rateLimit: { create: { max: 5 } } }))).toThrow(
        'rateLimit.create.windowSeconds must be a positive integer'
      );
      expect(() => defineEntity(minimalEntity({ rateLimit: { create: { max: 0, windowSeconds: 60 } } }))).toThrow(
        'rateLimit.create.max must be a positive integer'
      );
      expect(() => defineEntity(minimalEntity({ rateLimit: { create: { max: 1.5, windowSeconds: 60 } } }))).toThrow(
        'rateLimit.create.max must be a positive integer'
      );
    });

    it('throws on unknown keys', () => {
      expect(() => defineEntity(minimalEntity({ rateLimit: { update: { max: 1, windowSeconds: 1 } } }))).toThrow(
        'unknown keys: update'
      );
      expect(() =>
        defineEntity(minimalEntity({ rateLimit: { create: { max: 1, windowSeconds: 1, burst: 2 } } }))
      ).toThrow('unknown keys: burst');
    });
  });

  describe('validation — uniqueKeys', () => {
    it('passes when uniqueKeys reference valid fields', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            uniqueKeys: [{ fields: ['title'] }],
          })
        )
      ).not.toThrow();
    });

    it('throws when uniqueKeys reference non-existent fields', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            uniqueKeys: [{ fields: ['ghost'] }],
          })
        )
      ).toThrow('non-existent fields');
    });

    it('throws when uniqueKeys have empty fields array', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            uniqueKeys: [{ fields: [] }],
          })
        )
      ).toThrow('at least one field');
    });
  });

  describe('technical field customization', () => {
    it('allows customizing technical field properties while preserving type/visibility', () => {
      const result = defineEntity(
        minimalEntity({
          fields: {
            title: {
              type: 'text',
              visibility: 'user',
              validation: { required: true },
            },
            createdAt: {
              editable: 'admin',
              label: 'Date Created',
            },
          },
        })
      );

      const createdAt = result.fields.createdAt;
      expect(createdAt.type).toBe('timestamp'); // preserved
      expect(createdAt.visibility).toBe('technical'); // preserved
      expect(createdAt.editable).toBe('admin'); // user override
      expect(createdAt.label).toBe('Date Created'); // user override
    });
  });

  describe('multi-step form validation', () => {
    it('throws when multi-step form has no steps', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            form: {
              type: 'multi-step',
              steps: [],
            },
          })
        )
      ).toThrow('at least one step');
    });

    it('throws when step references non-existent field', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            form: {
              type: 'multi-step',
              steps: [{ label: 'Step 1', fields: ['title', 'ghostField'] }],
            },
          })
        )
      ).toThrow('non-existent fields');
    });

    // Note: Field step validation is not currently implemented
    it.skip('warns when fields are not included in any step', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      defineEntity(
        minimalEntity({
          form: {
            type: 'multi-step',
            steps: [{ label: 'Step 1', fields: ['title'] }],
          },
        })
      );

      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('fields not included in any step')
      );
      warnSpy.mockRestore();
    });

    // Note: Form rule validation is not currently implemented
    it.skip('validates dynamic form rules reference valid fields', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            form: {
              type: 'single',
              rules: [
                {
                  condition: { field: 'ghostField', value: 'test' },
                  showFields: ['title'],
                },
              ],
            },
          })
        )
      ).toThrow('non-existent condition fields');
    });

    // Note: Field dependency validation is not currently implemented
    it.skip('validates field dependencies reference valid fields', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            fields: {
              title: {
                name: 'title',
                label: 'Title',
                type: 'text',
                visibility: 'user',
                dependsOn: { field: 'ghostField' },
              },
            },
          })
        )
      ).toThrow('depends on non-existent field');
    });
  });

  describe('field merging behavior', () => {
    it('user fields override base fields but preserve type/visibility for technical fields', () => {
      const result = defineEntity(
        minimalEntity({
          fields: {
            title: {
              name: 'title',
              label: 'Title',
              type: 'text',
              visibility: 'user',
              validation: { required: true },
            },
            createdAt: {
              editable: 'admin',
              label: 'Created',
            },
            updatedAt: {
              hint: 'Last modified',
            },
          },
        })
      );

      // User overrides applied for technical fields that support merging
      expect(result.fields.createdAt.editable).toBe('admin');
      expect(result.fields.createdAt.label).toBe('Created');
      expect(result.fields.updatedAt.hint).toBe('Last modified');

      // Type/visibility preserved from base
      expect(result.fields.createdAt.type).toBe('timestamp');
      expect(result.fields.createdAt.visibility).toBe('technical');
      expect(result.fields.updatedAt.type).toBe('timestamp');
      expect(result.fields.updatedAt.visibility).toBe('technical');
    });

    it('merges validation rules correctly', () => {
      const result = defineEntity(
        minimalEntity({
          fields: {
            title: {
              name: 'title',
              label: 'Title',
              type: 'text',
              visibility: 'user',
              validation: { required: true, minLength: 5 },
            },
          },
        })
      );

      expect(result.fields.title!.validation?.required).toBe(true);
      expect(result.fields.title!.validation?.minLength).toBe(5);
    });
  });

  describe('error handling', () => {
    it('wraps errors with entity context', () => {
      try {
        defineEntity(
          minimalEntity({
            listFields: ['nonexistent'],
          })
        );
        expect.fail('Should have thrown');
      } catch (error: any) {
        expect(error.message).toContain('Product');
        expect(error.message).toContain('do not exist');
      }
    });

    it('handles undefined uniqueKeys entries gracefully', () => {
      // Should not throw on undefined entries (guarded in code)
      expect(() =>
        defineEntity(
          minimalEntity({
            uniqueKeys: [
              { fields: ['title'] },
              undefined as any,
              { fields: ['title'] },
            ],
          })
        )
      ).not.toThrow();
    });
  });

  describe('listCardFields validation', () => {
    it('throws when listCardFields reference non-existent fields', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            listCardFields: ['title', 'ghostField'],
          })
        )
      ).toThrow('do not exist');
    });

    it('passes when all listCardFields are valid', () => {
      expect(() =>
        defineEntity(
          minimalEntity({
            listCardFields: ['title'],
          })
        )
      ).not.toThrow();
    });
  });
});

describe('defineEntity: read-only view entities (view)', () => {
  const select = 'select p.id, p.status, p.title from products p';

  it('keeps the SELECT, resolves create / update / delete to server, describes it as a view', () => {
    const entity = defineEntity(minimalEntity({ view: select, access: { read: 'guest' } }));
    expect(entity.view).toBe(select);
    expect(entity.access).toMatchObject({ read: 'guest', create: 'server', update: 'server', delete: 'server' });
    expect(describeEntity(entity).view).toBe(select);
  });

  it('requires access.read and a non-empty SELECT', () => {
    expect(() => defineEntity(minimalEntity({ view: select }))).toThrow('access.read');
    expect(() => defineEntity(minimalEntity({ view: ' ', access: { read: 'guest' } }))).toThrow('view must be');
  });

  it('refuses writes and rules a view cannot hold', () => {
    for (const extra of [
      { access: { read: 'guest', create: 'user' } },
      { access: { read: 'guest', update: 'admin' } },
      { access: { read: 'guest', delete: 'admin' } },
      { access: { read: 'guest' }, ownership: { ownerFields: ['createdById'] } },
      { access: { read: 'guest' }, uniqueKeys: [{ fields: ['title'] }] },
      { access: { read: 'guest' }, rateLimit: { create: { max: 1, windowSeconds: 60 } } },
    ]) {
      expect(() => defineEntity(minimalEntity({ view: select, ...extra }))).toThrow('read-only');
    }
  });

  it('every write to it is refused, admins included', () => {
    const entity = defineEntity(minimalEntity({ view: select, access: { read: 'guest' } }));
    const admin = { uid: 'a', role: 'admin', tier: 'free', memberships: [] };
    const refused = expect.objectContaining({ code: 'permission-denied', details: expect.objectContaining({ reason: 'view' }) });
    expect(() => assertCanWrite(describeEntity(entity), { op: 'update', caller: admin, values: { title: 'x' } })).toThrow(refused);
    expect(() => assertNotView(entity, 'bulk')).toThrow(refused);
    expect(() => assertNotView(defineEntity(minimalEntity()), 'create')).not.toThrow();
  });
});

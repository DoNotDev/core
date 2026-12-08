// packages/core/utils/src/common/__tests__/chatText.test.ts

/**
 * @fileoverview Unit tests for the chat text renderer: `translateChatText` (verbatim `rendered`,
 * live params overlaid by the text's own) over `chatReleaseTranslator` (i18next on one release's
 * texts: flat dotted keys, plurals, a missing key throws).
 */

import { describe, expect, it } from 'vitest';

import { chatReleaseTranslator, translateChatText } from '../chatText';

const release = {
  version: 3,
  audience: 'pro',
  language: 'en',
  namespace: 'shop',
  messages: {
    'answer.role': 'You are the {{app}} assistant, {{tone}}.',
    'cart.items_one': '{{count}} item',
    'cart.items_other': '{{count}} items',
  },
} as const;

describe('chat text renderer', () => {
  it('renders a release text: flat dotted key, live params, the text\'s own params win, plurals', async () => {
    const t = await chatReleaseTranslator(release);
    const live = { app: 'Shop', tone: 'cold' };
    expect(translateChatText(t, { key: 'answer.role', params: { tone: 'warm' } }, live)).toBe(
      'You are the Shop assistant, warm.'
    );
    expect(translateChatText(t, { key: 'cart.items', params: { count: 1 } })).toBe('1 item');
    expect(translateChatText(t, { key: 'cart.items', params: { count: 3 } })).toBe('3 items');
  });

  it('a stored text shows verbatim; a key the release lacks throws', async () => {
    const t = await chatReleaseTranslator(release);
    expect(translateChatText(t, { key: 'gone', rendered: 'As seen' })).toBe('As seen');
    expect(() => translateChatText(t, { key: 'gone' })).toThrow(/v3 \(pro, en\) has no text "gone"/);
  });
});

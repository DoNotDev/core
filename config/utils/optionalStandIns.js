/**
 * @fileoverview Vite stand-ins for uninstalled optional `@donotdev/*` feature packages
 * @description `@donotdev/ui`, `@donotdev/templates` and the feature packages read an optional
 * feature by NAME (`import { useAuth } from '@donotdev/auth'`), so the bundler keeps only what is
 * used (a namespace import kept the whole package barrel in every first load: crud's field
 * editors, auth's react-hook-form...). When the app does not install the feature, Vite resolves
 * it to a module exporting exactly these names as `undefined` (ES named imports are checked
 * statically, unlike Next's `empty.cjs`, which accepts any name). SSOT: every value import of a
 * listed package in packages/ui/src, packages/templates/src and packages/features/*\/src must be
 * in its list (`optionalStandIns.test.ts` scans for it, and for namespace imports).
 *
 * @version 0.2.0
 * @since 0.4.3
 * @author AMBROISE PARK Consulting
 */

/**
 * Package specifier (a package or one of its subpaths) → the names imported from it as values.
 * A subpath is a key of its own: `@donotdev/ai/chatbot`.
 */
export const OPTIONAL_STAND_INS = {
  '@donotdev/crud': [
    'useRelatedItems',
    'matchesFilter',
    'useEntityForm',
    'useFormStore',
    'FormNavigationProvider',
    'useFormError',
    'useFieldConditions',
    'useCrud',
    'useReport',
    'getCrudService',
    'useCrudList',
    'useCrudDoc',
    'useCrudCardList',
    'useEntityFavorites',
    'useCrudFilters',
    'useCrudPageSize',
    'useEntityWorkflow',
    'useReferenceResolver',
    'useChildRows',
    'useJoinedForm',
    'DisplayFieldRenderer',
    'FormFieldRenderer',
    'UploadProvider',
    'EntityFilters',
    'CrudCard',
    'DisplayThumbnail',
    'translateFieldLabel',
    'formatValue',
    'translateLabel',
    'applyFilters',
    'applySearch',
    'callerMay',
    'preloadFieldEditorsOnIntent',
    'useIdleAppFieldEditors',
  ],
  '@donotdev/auth': [
    'useAuth',
    'useDeleteAccount',
    'PasswordResetCallback',
    'MultipleAuthProviders',
    'ConfirmDeleteDialog',
    'ReauthDialog',
  ],
  '@donotdev/billing': [
    'useStripeBilling',
    'StripeCheckoutButton',
    'ProductCard',
    'SubscriptionManager',
    'SecurityNotice',
  ],
  '@donotdev/oauth': ['useOAuth'],
  '@donotdev/ai': ['useChatbot', 'ChatBotMount', 'ChatTranscript', 'ChatbotRuntimeProvider'],
  '@donotdev/ai/chatbot': ['createCallableTransport', 'createChatbotStore', 'chatbotRuntimeOf'],
  '@donotdev/ai/chatbot/react': ['InlineChatPanel'],
  '@donotdev/ai/entities': [
    'aiBotEntity',
    'aiBotVersionEntity',
    'aiConversationView',
    'aiFaqEntryEntity',
    'aiReportEntity',
    'aiTaskEntity',
    'aiTurnEntity',
  ],
};

/**
 * Source of a stand-in module: each name exported as `undefined`.
 *
 * @param {string} specifier - Key of {@link OPTIONAL_STAND_INS}
 * @returns {string} ES module source
 */
export function standInSource(specifier) {
  return OPTIONAL_STAND_INS[specifier]
    .map((name) => `export const ${name} = undefined;`)
    .join('\n');
}

/**
 * @fileoverview The app's money formats (build side)
 * @description Resolves the build option `i18n.moneyFormat` of `defineViteConfig` /
 * `defineNextConfig`: per language (base code: `ko` covers `ko-KR`), a template that
 * places the amount and the currency symbol, e.g. `{ ko: '{{amount}}{{symbol}}' }` for
 * `1,000€` where the browser's standard (CLDR) Korean format prints `€1,000`;
 * `{{amount_no_decimals}}` in place of `{{amount}}` drops the cents (`1,300€`, not
 * `1,300.00€`), as Shopify's money format placeholder of the same name. Default
 * `{}` (the one place it is written): every language keeps the standard format. As a
 * Shopify store's money format, it is the app's choice, not a framework rule per country.
 * Discovery carries it to the generated i18n config (`_DNDEV_CONFIG_.i18n.moneyFormat`:
 * Vite `virtual:i18n` and the prerender, Next `src/config/dndev-config-i18n.js`), read
 * at runtime by `formatCurrency()` (`@donotdev/core`).
 *
 * @version 0.1.0
 * @since 0.3.15
 * @author AMBROISE PARK Consulting
 */

import { createBuildError } from './buildError.js';

/** A base language code (`ko`, `fr`, `zh`): the key of one template. */
const LANGUAGE_CODE = /^[a-z]{2,3}$/;

/** A placeholder of a template: `{{amount}}`, `{{amount_no_decimals}}` or `{{symbol}}`. */
const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/**
 * The app's money formats: the `i18n.moneyFormat` build option, validated (each key a
 * base language code, each template holding `{{symbol}}` and one amount placeholder,
 * `{{amount}}` or `{{amount_no_decimals}}`, once each and nothing else), or `{}` when
 * the app sets none.
 *
 * @param {unknown} moneyFormat - The `i18n.moneyFormat` build option (`undefined` or `null`: not set)
 * @returns {Record<string, string>} Template per base language code
 * @throws {Error} `[dndev-i18n] i18n.moneyFormat ...` when it is set and not valid
 *
 * @example
 * resolveAppMoneyFormat(undefined); // {}
 * resolveAppMoneyFormat({ ko: '{{amount}}{{symbol}}' }); // { ko: '{{amount}}{{symbol}}' }
 * resolveAppMoneyFormat({ ko: '{{amount_no_decimals}}{{symbol}}' }); // rents: 1,300€
 *
 * @since 0.3.15
 */
export function resolveAppMoneyFormat(moneyFormat) {
  if (moneyFormat === undefined || moneyFormat === null) {
    return {};
  }
  const fix = `Set templates per base language in vite.config.ts / next.config.ts: define*Config({ appConfig, i18n: { moneyFormat: { ko: '{{amount}}{{symbol}}' } } }), or remove it for the standard format.`;
  if (typeof moneyFormat !== 'object' || Array.isArray(moneyFormat)) {
    throw createBuildError(
      'dndev-i18n',
      `i18n.moneyFormat must be an object of templates per language. Got ${JSON.stringify(moneyFormat)}. ${fix}`,
      'invalid-option'
    );
  }
  for (const [language, template] of Object.entries(moneyFormat)) {
    if (!LANGUAGE_CODE.test(language)) {
      throw createBuildError(
        'dndev-i18n',
        `i18n.moneyFormat key "${language}" must be a base language code ('ko', not 'ko-KR'). ${fix}`,
        'invalid-option'
      );
    }
    const placeholders =
      typeof template === 'string'
        ? [...template.matchAll(PLACEHOLDER)].map((match) => match[1]).sort()
        : [];
    const shape = placeholders.join(',');
    if (shape !== 'amount,symbol' && shape !== 'amount_no_decimals,symbol') {
      throw createBuildError(
        'dndev-i18n',
        `i18n.moneyFormat.${language} must hold {{symbol}} and one of {{amount}} / {{amount_no_decimals}}, once each and no other placeholder. Got ${JSON.stringify(template)}. ${fix}`,
        'invalid-option'
      );
    }
  }
  return { ...moneyFormat };
}

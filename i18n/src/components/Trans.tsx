'use client';
// packages/core/i18n/src/components/Trans.tsx

/**
 * @fileoverview Rich Text Translation Component
 * @description Wrapper around i18next Trans with predefined styling components.
 * Allows inline styling in translation strings using predefined tags.
 *
 * @example
 * ```json
 * { "hero.title": "<accent>2 weeks</accent> to ship" }
 * ```
 *
 * ```tsx
 * <Trans ns="kickstart" i18nKey="hero.title" />
 * ```
 *
 * @version 0.2.0
 * @since 0.0.4
 * @author AMBROISE PARK Consulting
 */

import type { ReactElement } from 'react';
import { Trans as I18nTrans } from 'react-i18next';
import type { TransProps } from 'react-i18next';

import { DNDEV_DEFAULT_NAMESPACE, useTranslation } from '../hooks/useTranslation';

// The tags' colours (.dndev-trans-*) are in the stylesheet every app loads (@donotdev/ui styles/index.css), so the
// server HTML paints them on the first frame. They were injected from JavaScript: the accents
// only appeared after hydration (owner 2026-12-06, APC colours shifting).

/**
 * Predefined styling components for use in translation strings.
 *
 * Available tags:
 * - `<accent>` - Accent color emphasis
 * - `<primary>` - Primary brand color
 * - `<muted>` - De-emphasized text
 * - `<success>` - Positive/success color
 * - `<warning>` - Warning/caution color
 * - `<error>` - Error/destructive color
 * - `<bold>` - Bold text (font-weight: 700)
 * - `<code>` - Inline code styling
 */
const TRANS_COMPONENTS: Record<string, ReactElement> = {
  accent: <span className="dndev-trans-accent" />,
  primary: <span className="dndev-trans-primary" />,
  muted: <span className="dndev-trans-muted" />,
  success: <span className="dndev-trans-success" />,
  warning: <span className="dndev-trans-warning" />,
  error: <span className="dndev-trans-error" />,
  bold: <strong />,
  code: <code className="dndev-text-base" data-variant="code" />,
};

/**
 * Trans component props - extends i18next TransProps
 */
export type DoNotDevTransProps = Omit<
  TransProps<string>,
  'components' | 'ns'
> & {
  /** Namespace - accepts any string */
  ns?: string;
  /** Additional custom components (merged with predefined ones) */
  components?: Record<string, ReactElement>;
};

/**
 * Rich text translation component with predefined styling tags.
 *
 * Use this instead of `t()` when you need inline styling in translations.
 * Plain `t()` returns raw string with tags visible as text.
 *
 * @example
 * ```tsx
 * // Translation: "<accent>MVP</accent> in 2 weeks"
 * <Trans ns={NAMESPACE} i18nKey="hero.title" />
 *
 * // With custom components
 * <Trans
 *   ns={NAMESPACE}
 *   i18nKey="hero.title"
 *   components={{ highlight: <mark /> }}
 * />
 * ```
 */
export function Trans({ components, ns, t, ...props }: DoNotDevTransProps) {
  // The framework hook: the namespace is loaded before the text renders (never keys),
  // and the server render and hydration pass translate in the request language
  const { t: translate } = useTranslation(ns ?? DNDEV_DEFAULT_NAMESPACE);
  return (
    <I18nTrans
      {...props}
      ns={ns}
      t={t ?? translate}
      components={{ ...TRANS_COMPONENTS, ...components }}
    />
  );
}

/**
 * List of available predefined tags for documentation/AI reference
 */
export const TRANS_TAGS = [
  'accent',
  'primary',
  'muted',
  'success',
  'warning',
  'error',
  'bold',
  'code',
] as const;

/** Allowed tag names for the Trans component's rich text interpolation. */
export type TransTag = (typeof TRANS_TAGS)[number];

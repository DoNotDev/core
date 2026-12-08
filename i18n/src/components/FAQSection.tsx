'use client';
// packages/core/i18n/src/components/FAQSection.tsx

/**
 * @fileoverview FAQ Section Component
 * @description FAQ section component that displays frequently asked questions using accordion components. Supports translation and dynamic FAQ item loading.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { TFunction } from 'i18next';
import type { ReactNode } from 'react';

import { Accordion, Grid, Stack, Text, type GridCols } from '@donotdev/components';
import { jsonScriptText, translateObjectArray } from '@donotdev/utils';

/** One FAQ entry, already translated and rendered by the caller. */
export interface FAQItem {
  /** Accordion trigger content, rendered as given */
  question: ReactNode;

  /** Accordion panel content, rendered as given */
  answer: ReactNode;
}

interface FAQSectionBaseProps {
  /** CSS class name for the container */
  className?: string;

  /** CSS class name for each accordion item */
  itemClassName?: string;

  /**
   * `'accordion'`: collapsible items, one open at a time. `'list'`: every question and
   * answer in plain sight, no accordion, in a grid of 1 column on small screens and 2 from
   * medium up (`gridCols` is ignored). In `'list'` each question is a semibold `h3` and each
   * answer a muted `p`; in items mode the given nodes are placed inside them.
   * @default 'accordion'
   */
  layout?: 'accordion' | 'list';

  /**
   * Emit schema.org `FAQPage` JSON-LD (`<script type="application/ld+json">`, `<` escaped)
   * for the items shown. Only items whose question and answer are both plain strings are
   * included: keys mode always yields strings; in items mode, items with a ReactNode
   * question or answer are left out (no script when none qualifies).
   * @default true
   */
  jsonLd?: boolean;

  /**
   * Lay the questions out in a responsive grid; passed to the Accordion (`'accordion'`
   * layout only). Same type as `Section`'s `gridCols`. Absent = one column.
   * @example [1, 1, 2, 2] - 1 column on mobile/tablet, 2 on laptop/desktop
   */
  gridCols?: GridCols;

  /** ARIA label for the FAQ section */
  'aria-label'?: string;
}

/** Data-driven FAQ: a ready list built by the app. */
interface FAQSectionItemsProps extends FAQSectionBaseProps {
  /** Ready list of translated questions and answers, rendered in order */
  items: FAQItem[];
  t?: never;
  keyPrefix?: never;
  maxIndex?: never;
}

/** Static FAQ: items read from translation keys `${keyPrefix}.N.q` / `.a`. */
interface FAQSectionKeysProps extends FAQSectionBaseProps {
  /** Translation function from useTranslation hook */
  t: TFunction;

  /** Base key prefix for the FAQ items (e.g., 'faqs.items') */
  keyPrefix: string;

  /** Maximum number of FAQ items to check (exclusive, so 50 means indices 0-49) */
  maxIndex?: number;
  items?: never;
}

/** Props for the FAQ accordion section: either `items`, or `t` + `keyPrefix`. */
export type FAQSectionProps = FAQSectionItemsProps | FAQSectionKeysProps;

/**
 * FAQSection component for displaying frequently asked questions.
 * Keys mode builds its items with translateObjectArray; both modes share one render path.
 *
 * @example
 * // Static FAQ from translation keys
 * const { t } = useTranslation(['faq']);
 * <FAQSection t={t} keyPrefix="faqs.items" maxIndex={30} />
 *
 * @example
 * // Every answer in plain sight, two columns from medium up
 * <FAQSection t={t} keyPrefix="faqs.items" layout="list" />
 *
 * @example
 * // Data-driven FAQ: items built by the app
 * <FAQSection
 *   gridCols={[1, 1, 2, 2]}
 *   items={faq.map(({ question, answer }) => ({
 *     question: <Text as="span" weight="semibold">{question}</Text>,
 *     answer: <Text variant="muted">{answer}</Text>,
 *   }))}
 * />
 */
function FAQSection(props: FAQSectionProps) {
  const {
    layout = 'accordion',
    jsonLd = true,
    gridCols,
    className = '',
    itemClassName,
    'aria-label': ariaLabel = 'Frequently Asked Questions',
  } = props;

  // `raw` is the caller's question/answer as given (strings in keys mode); the accordion
  // renders the styled `question`/`answer`.
  const entries: { raw: FAQItem; styled: FAQItem }[] = props.items
    ? props.items.map((item) => ({ raw: item, styled: item }))
    : translateObjectArray(props.t, props.keyPrefix, props.maxIndex ?? 50, [
        'q',
        'a',
      ] as const).map((faq) => ({
        raw: { question: faq.q, answer: faq.a },
        styled: {
          question: (
            <Text as="span" level="h4">
              {faq.q}
            </Text>
          ),
          answer: <Text variant="muted">{faq.a}</Text>,
        },
      }));

  if (entries.length === 0) {
    return null;
  }

  const mainEntity = entries.flatMap(({ raw }) =>
    typeof raw.question === 'string' && typeof raw.answer === 'string'
      ? [
          {
            '@type': 'Question',
            name: raw.question,
            acceptedAnswer: { '@type': 'Answer', text: raw.answer },
          },
        ]
      : []
  );

  const jsonLdScript =
    jsonLd && mainEntity.length > 0 ? (
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonScriptText({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity,
          }),
        }}
      />
    ) : null;

  if (layout === 'list') {
    return (
      <Stack aria-label={ariaLabel} className={className}>
        <Grid cols={[1, 1, 2, 2]} gap="large">
          {entries.map(({ raw }, index) => (
            <Stack key={index} gap="tight" align="start">
              <Text as="h3" weight="semibold">
                {raw.question}
              </Text>
              <Text as="p" variant="muted">
                {raw.answer}
              </Text>
            </Stack>
          ))}
        </Grid>
        {jsonLdScript}
      </Stack>
    );
  }

  const accordionItems = entries.map(({ styled }, index) => ({
    value: `item-${index}`,
    trigger: styled.question,
    content: styled.answer,
  }));

  return (
    <Stack aria-label={ariaLabel} className={className}>
      <Accordion
        type="single"
        collapsible
        items={accordionItems}
        gridCols={gridCols}
        itemClassName={itemClassName}
      />
      {jsonLdScript}
    </Stack>
  );
}

export default FAQSection;

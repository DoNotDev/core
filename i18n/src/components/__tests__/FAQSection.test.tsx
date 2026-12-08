// packages/core/i18n/src/components/__tests__/FAQSection.test.tsx

import type { TFunction } from 'i18next';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Text } from '@donotdev/components';

import FAQSection from '../FAQSection';

const messages: Record<string, string> = {
  'faq.0.q': 'Question A',
  'faq.0.a': 'Answer A',
  'faq.1.q': 'Question B',
  'faq.1.a': 'Answer B',
};
// Missing keys echo the key, as i18next does.
const t = ((key: string) => messages[key] ?? key) as unknown as TFunction;

describe('FAQSection gridCols', () => {
  it('absent: the Accordion stays a single column', () => {
    const html = renderToString(<FAQSection t={t} keyPrefix="faq" maxIndex={4} />);
    expect(html).toContain('Question A');
    expect(html).not.toContain('dndev-grid-component');
  });

  it('present: passed to the Accordion, questions keep their order', () => {
    const html = renderToString(
      <FAQSection t={t} keyPrefix="faq" maxIndex={4} gridCols={[1, 1, 2, 2]} />
    );
    expect(html).toContain('dndev-grid-component');
    expect(html).toContain('--grid-cols-laptop:2');
    expect(html.indexOf('Question A')).toBeLessThan(html.indexOf('Question B'));
  });
});

describe('FAQSection items mode', () => {
  const items = [
    { question: <b>Item Q1</b>, answer: <i>Item A1</i> },
    { question: 'Item Q2', answer: 'Item A2' },
  ];

  it('renders questions and answers in order', () => {
    const html = renderToString(<FAQSection items={items} />);
    expect(html).toContain('<b>Item Q1</b>');
    expect(html).toContain('<i>Item A1</i>');
    expect(html.indexOf('Item Q1')).toBeLessThan(html.indexOf('Item A1'));
    expect(html.indexOf('Item A1')).toBeLessThan(html.indexOf('Item Q2'));
    expect(html.indexOf('Item Q2')).toBeLessThan(html.indexOf('Item A2'));
  });

  it('gridCols passes through', () => {
    const html = renderToString(<FAQSection items={items} gridCols={[1, 1, 2, 2]} />);
    expect(html).toContain('--grid-cols-laptop:2');
  });

  it('empty items render nothing', () => {
    expect(renderToString(<FAQSection items={[]} />)).toBe('');
  });
});

describe('FAQSection keys mode', () => {
  it('keeps wrapping questions and answers in Text, with item-N values', () => {
    const keys = renderToString(<FAQSection t={t} keyPrefix="faq" maxIndex={4} jsonLd={false} />);
    const items = renderToString(
      <FAQSection
        items={[
          { question: <Text as="span" level="h4">Question A</Text>, answer: <Text variant="muted">Answer A</Text> },
          { question: <Text as="span" level="h4">Question B</Text>, answer: <Text variant="muted">Answer B</Text> },
        ]}
      />
    );
    expect(keys).toBe(items);
    expect(keys).toContain('Answer B');
  });
});

describe('FAQSection itemClassName', () => {
  it('is added to every accordion item', () => {
    const html = renderToString(
      <FAQSection items={[{ question: 'Q1', answer: 'A1' }, { question: 'Q2', answer: 'A2' }]} itemClassName="faq-item" />
    );
    expect(html.match(/class="dndev-accordion-item faq-item"/g)).toHaveLength(2);
  });
});

const ldOf = (html: string) => {
  const m = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/);
  return m ? JSON.parse(m[1]) : null;
};

describe('FAQSection layout list', () => {
  it('shows every answer, no accordion, in a 1/1/2/2 grid', () => {
    const html = renderToString(<FAQSection t={t} keyPrefix="faq" maxIndex={4} layout="list" />);
    expect(html).not.toContain('dndev-accordion');
    expect(html).toContain('--grid-cols-laptop:2');
    expect(html).toContain('<h3');
    expect(html).toContain('Answer A');
    expect(html).toContain('Answer B');
    expect(html.indexOf('Question A')).toBeLessThan(html.indexOf('Answer A'));
    expect(html.indexOf('Answer A')).toBeLessThan(html.indexOf('Question B'));
  });
});

describe('FAQSection JSON-LD', () => {
  it('contains exactly the shown string items', () => {
    const html = renderToString(
      <FAQSection
        items={[
          { question: 'Q1', answer: 'A1' },
          { question: <b>Q2</b>, answer: 'A2' },
          { question: 'Q3', answer: <i>A3</i> },
          { question: 'Q4', answer: 'A4' },
        ]}
      />
    );
    expect(ldOf(html)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        { '@type': 'Question', name: 'Q1', acceptedAnswer: { '@type': 'Answer', text: 'A1' } },
        { '@type': 'Question', name: 'Q4', acceptedAnswer: { '@type': 'Answer', text: 'A4' } },
      ],
    });
  });

  it('keys mode emits every item, in list layout too', () => {
    const ld = ldOf(renderToString(<FAQSection t={t} keyPrefix="faq" maxIndex={4} layout="list" />));
    expect(ld.mainEntity.map((e: { name: string }) => e.name)).toEqual(['Question A', 'Question B']);
  });

  it('escapes <', () => {
    const html = renderToString(<FAQSection items={[{ question: 'Q</script>', answer: 'A' }]} />);
    const script = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1];
    expect(script).not.toContain('<');
    expect(script).toContain('\\u003c');
    expect(ldOf(html).mainEntity[0].name).toBe('Q</script>');
  });

  it('jsonLd={false} emits nothing', () => {
    const html = renderToString(<FAQSection t={t} keyPrefix="faq" maxIndex={4} jsonLd={false} />);
    expect(html).not.toContain('ld+json');
  });
});

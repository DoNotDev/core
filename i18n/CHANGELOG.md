# @donotdev/i18n

## 0.5.0

### Minor Changes

- Lazy namespaces load per page on Next and Vite, wait instead of showing keys, preload when idle and on hover of a language picker (see `@donotdev/core`, decision `2026-12-13-bundle-next-steps` D3). New exports: `preloadLanguage`, `useLanguagePrefetch` / `LanguagePrefetch`, `createTranslationRecorder` / `TranslationRecorder`, `TRANSLATION_SCRIPT_ATTRIBUTE`. `useLanguageSelector()` returns `preloadIntent(lng)`. `RequestLanguageProvider` takes `recorder`.

### Patch Changes

- `Trans` reads through `useTranslation` (namespace guaranteed, request language). The backend's 5-minute error cache is removed: a failed chunk reloads the page once instead of showing keys for 5 minutes.

- `useTranslation`: a render that waited for a namespace calls `use()` again once it is loaded. React refuses a replay (transition, hydration) that suspended on `use()` and then does not call it: shopkb's AuthSheet threw React #467 on load.

## 0.2.0 – 0.4.2

Shipped across 0.2.0 to 0.4.2; not split by release at the time.

### Minor Changes

- FAQSection: `gridCols` (same type as `Section`'s) passed to its Accordion, e.g. `[1, 1, 2, 2]` for 1 column on mobile/tablet and 2 on laptop/desktop. Absent: unchanged.

- FAQSection: `items` input (`{ question, answer }[]` of ReactNode, built by the app) for data-driven FAQs. Props are now a union: `items`, or `t` + `keyPrefix` (+ `maxIndex`); keys mode builds the same list internally and renders through the same path, output unchanged.

### Patch Changes

- FAQSection: `itemClassName` is applied to each accordion item (passed to the Accordion's new `itemClassName`). It was declared and documented but never used, so passing it did nothing.

- `LanguageToggleGroup`: the group frame uses `--radius-interactive` (like `ToggleGroup`); it used the undefined `--radius-lg` and drew square.

## 0.1.43

### Patch Changes

- Updated dependencies [a4c57d7]
- Updated dependencies [2b8210a]
  - @donotdev/components@0.1.44
  - @donotdev/utils@0.1.43
  - @donotdev/stores@0.1.43
